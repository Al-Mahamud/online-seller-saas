package com.mojud.identity.auth;

import com.mojud.identity.AuthenticatedUser;
import com.mojud.identity.account.ContactConflicts;
import com.mojud.identity.account.MeResponse;
import com.mojud.identity.account.User;
import com.mojud.identity.account.UserIds;
import com.mojud.identity.account.UserRepository;
import com.mojud.identity.otp.OtpChannel;
import com.mojud.identity.otp.OtpDestination;
import com.mojud.identity.otp.OtpPurpose;
import com.mojud.identity.otp.OtpService;
import com.mojud.identity.twofactor.TwoFactor;
import com.mojud.shared.email.EmailAddress;
import com.mojud.shared.error.ApiException;
import com.mojud.shared.error.ErrorCode;
import com.mojud.shared.phone.PhoneNumber;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import java.util.Optional;
import java.util.Set;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Sign-up and sign-in. The methods are deliberately not transactional: a code is checked in its
 * own short transaction ({@link OtpService#consume}) before any other work, so a request never
 * holds two database connections, and a failed guess is counted whatever happens afterwards.
 *
 * <p>People sign in with a User ID and password. Only verified phones and emails identify an
 * account for recovery (V5__verified_contacts_unique.sql).
 */
@Service
class AuthService {

    private final UserRepository users;
    private final OtpService otp;
    private final PasswordEncoder passwords;
    private final AuthenticationManager authentication;
    private final LoginSessions sessions;
    private final AuthRateLimits limits;
    private final TransactionTemplate transactions;
    private final TwoFactor twoFactor;
    private final SecurityEmails emails;
    private final Clock clock;

    AuthService(UserRepository users, OtpService otp, PasswordEncoder passwords, AuthenticationManager authentication,
            LoginSessions sessions, AuthRateLimits limits, TransactionTemplate transactions, TwoFactor twoFactor,
            SecurityEmails emails, Clock clock) {
        this.twoFactor = twoFactor;
        this.emails = emails;
        this.users = users;
        this.otp = otp;
        this.passwords = passwords;
        this.authentication = authentication;
        this.sessions = sessions;
        this.limits = limits;
        this.transactions = transactions;
        this.clock = clock;
    }

    /**
     * Sends a code only when it can be used: sign-up codes to a phone or email no account has
     * verified, User ID recovery codes to one an account has verified.
     *
     * <p>Sign-up says plainly when the phone or email already has an account
     * ({@code account.phone_taken} or {@code account.email_taken}), so that person is sent to sign
     * in instead of waiting for a code that never comes. This shows that an account exists, a
     * choice made for clarity (Dec 2026). The limits apply before the lookup, so probing stays
     * slow (20 an hour from one IP). Recovery still answers the same either way.
     *
     * @throws ApiException {@code account.phone_taken} or {@code account.email_taken} for SIGNUP
     */
    void requestCode(OtpDestination destination, OtpPurpose purpose, String clientIp) {
        if (purpose == OtpPurpose.VERIFY_CONTACT || purpose == OtpPurpose.PASSWORD_RESET) {
            // Through /api/v1/me/contact/code and /api/v1/auth/password/code.
            throw ApiException.invalidField("purpose", "field.invalid_value");
        }
        otp.requireAvailable(destination.channel());
        limits.codeRequested(destination.value(), purpose, clientIp);
        Optional<User> holder = users.findVerified(destination);
        if (purpose == OtpPurpose.SIGNUP) {
            if (holder.isPresent()) {
                throw new ApiException(destination.isPhone() ? ErrorCode.PHONE_TAKEN : ErrorCode.EMAIL_TAKEN);
            }
            otp.issue(destination, purpose);
        } else if (holder.map(User::isActive).orElse(false)) {
            // A disabled account gets no codes: it cannot use them, and each SMS costs money.
            otp.issue(destination, purpose);
        }
    }

    /**
     * Sends a PASSWORD_RESET code to the phone or email of the account with this User ID. As with
     * {@link #requestCode}, the answer is the same whether or not there is such an account.
     */
    void requestPasswordCode(String userId, String clientIp) {
        if (otp.availableChannels().isEmpty()) {
            throw new ApiException(ErrorCode.OTP_CHANNEL_UNAVAILABLE);
        }
        limits.codeRequested(userId, OtpPurpose.PASSWORD_RESET, clientIp);
        users.findByUserId(userId).filter(User::isActive).flatMap(this::recoveryDestination)
                .ifPresent(destination -> otp.issue(destination, OtpPurpose.PASSWORD_RESET));
    }

    /** The account's verified phone, or its verified email: whichever can be reached right now. */
    private Optional<OtpDestination> recoveryDestination(User user) {
        Set<OtpChannel> channels = otp.availableChannels();
        if (user.isPhoneVerified() && channels.contains(OtpChannel.PHONE)) {
            return Optional.of(OtpDestination.phone(user.getPhone()));
        }
        if (user.isEmailVerified() && channels.contains(OtpChannel.EMAIL)) {
            return user.getEmail().map(OtpDestination::email);
        }
        return Optional.empty();
    }

    /** False when taken or reserved. Every check says whether an ID exists, so they are limited per IP. */
    boolean isUserIdAvailable(String input, String clientIp) {
        limits.userIdCheckPerIp.acquire(clientIp);
        String userId = UserIds.require(input, "userId");
        return !UserIds.isReserved(userId) && !users.existsByUserId(userId);
    }

    /** Proving the phone or email with a code is what earns the answer, so strangers learn nothing. */
    String recoverUserId(OtpDestination destination, String code, String clientIp) {
        limits.checkReset(destination.value(), clientIp);
        try {
            otp.consume(destination, OtpPurpose.USER_ID_RECOVERY, code);
        } catch (ApiException e) {
            limits.resetFailed(destination.value(), clientIp);
            throw e;
        }
        User user = users.findVerified(destination).orElseThrow(() -> new ApiException(ErrorCode.OTP_INVALID));
        if (!user.isActive()) {
            throw new ApiException(ErrorCode.ACCOUNT_DISABLED);
        }
        return user.getUserId();
    }

    /**
     * Creates the account and signs it in. The code is checked before the phone or email is
     * compared, so a wrong code never reveals whether one is taken. Guesses at one code are limited
     * by the code itself (five per code, five codes per hour per destination); the per-IP limit
     * stops a client from trying many codes.
     */
    MeResponse signUp(SignUp command, String clientIp, HttpServletRequest request, HttpServletResponse response) {
        limits.signupPerIp.acquire(clientIp);
        // Checked before the code, so a bad name or a taken User ID does not use the code up. The
        // availability check says as much about the ID to anyone who asks.
        User.cleanName(command.name());
        if (UserIds.isReserved(command.userId()) || users.existsByUserId(command.userId())) {
            throw new ApiException(ErrorCode.USER_ID_TAKEN);
        }
        OtpDestination verified = command.codeSentToPhone()
                ? OtpDestination.phone(command.phone())
                : OtpDestination.email(command.email());
        otp.consume(verified, OtpPurpose.SIGNUP, command.code());
        // Hashing takes a moment on purpose, so it happens before the transaction starts.
        User account = User.signUp(command.userId(), command.name(), command.phone(), command.email(),
                passwords.encode(command.password()), command.locale(), command.codeSentToPhone(), clock.instant());
        User user;
        try {
            // The unique indexes decide, which also covers two sign-ups racing for the same phone,
            // email or User ID.
            user = transactions.execute(status -> users.saveAndFlush(account));
        } catch (DataIntegrityViolationException e) {
            throw ContactConflicts.translate(e);
        }
        sessions.start(principal(user, false), user.getLocale(), request, response);
        return MeResponse.of(user);
    }

    /**
     * Signed in: the account. Empty: the password was right, but the account has two-step sign-in,
     * so the session waits for a code from the app ({@link #completeSecondStep}).
     */
    Optional<MeResponse> logIn(String userId, String password, String clientIp,
            HttpServletRequest request, HttpServletResponse response) {
        limits.checkLogin(userId, clientIp);
        Authentication result;
        try {
            result = authentication.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(userId, password));
        } catch (AuthenticationException e) {
            limits.loginFailed(userId, clientIp);
            throw new ApiException(ErrorCode.INVALID_CREDENTIALS);
        }
        AccountUserDetailsService.Account account = (AccountUserDetailsService.Account) result.getPrincipal();
        User user = users.findById(account.id()).orElseThrow();
        if (!user.isActive()) {
            throw new ApiException(ErrorCode.ACCOUNT_DISABLED);
        }
        if (user.startingPasswordExpired(clock.instant())) {
            // The right starting password, but too late: the business sends a new one.
            throw new ApiException(ErrorCode.STARTING_PASSWORD_EXPIRED);
        }
        if (user.isTwoFactorEnabled()) {
            // The failure count is cleared only once the second step is passed too.
            sessions.awaitSecondStep(user.getId(), userId, request);
            return Optional.empty();
        }
        limits.loginSucceeded(userId, clientIp);
        sessions.start(principal(user, false), user.getLocale(), request, response);
        PasswordGate.mark(request, user);
        return Optional.of(MeResponse.of(user));
    }

    /**
     * The second step: a code from the authenticator app, or a recovery code. Wrong codes count as
     * failed sign-ins for the login typed in the first step; five on one attempt and the password
     * is needed again ({@code auth.two_factor_expired}), as it is after five minutes.
     */
    MeResponse completeSecondStep(String code, String clientIp, HttpServletRequest request, HttpServletResponse response) {
        LoginSessions.PendingSecondStep pending = sessions.pendingSecondStep(request)
                .orElseThrow(() -> new ApiException(ErrorCode.AUTH_TWO_FACTOR_EXPIRED));
        limits.checkLogin(pending.login(), clientIp);
        TwoFactor.Verified verified;
        try {
            verified = twoFactor.verify(pending.userId(), code);
        } catch (ApiException e) {
            limits.loginFailed(pending.login(), clientIp);
            sessions.secondStepFailed(pending, request);
            throw e.code() == ErrorCode.TWO_FACTOR_NOT_ENABLED ? new ApiException(ErrorCode.AUTH_TWO_FACTOR_EXPIRED) : e;
        }
        User user = users.findById(pending.userId()).orElseThrow(() -> new ApiException(ErrorCode.AUTH_TWO_FACTOR_EXPIRED));
        if (!user.isActive()) {
            throw new ApiException(ErrorCode.ACCOUNT_DISABLED);
        }
        limits.loginSucceeded(pending.login(), clientIp);
        sessions.start(principal(user, true), user.getLocale(), request, response);
        PasswordGate.mark(request, user);
        if (verified.recoveryCode()) {
            emails.recoveryCodeUsed(user, verified.recoveryCodesLeft());
        }
        return MeResponse.of(user);
    }

    /**
     * Sets a new password after proving the account's phone or email with a code, and signs the
     * user out on every device, in case someone else knew the old password. Wrong codes count as
     * failed sign-ins, and an unknown User ID answers as a wrong code does. The user then signs in
     * with the new password.
     */
    void resetPassword(String userId, String code, String newPassword, String clientIp) {
        limits.checkReset(userId, clientIp);
        User user;
        try {
            user = users.findByUserId(userId).orElseThrow(() -> new ApiException(ErrorCode.OTP_INVALID));
            OtpDestination destination = recoveryDestination(user)
                    .orElseThrow(() -> new ApiException(ErrorCode.OTP_INVALID));
            otp.consume(destination, OtpPurpose.PASSWORD_RESET, code);
        } catch (ApiException e) {
            limits.resetFailed(userId, clientIp);
            throw e;
        }
        // Reported only after a right code, as for sign-in, so it reveals nothing to strangers.
        if (!user.isActive()) {
            throw new ApiException(ErrorCode.ACCOUNT_DISABLED);
        }
        String hash = passwords.encode(newPassword);
        transactions.executeWithoutResult(status -> {
            User current = users.findById(user.getId()).orElseThrow();
            current.changePassword(hash, clock.instant());
        });
        limits.accountRecovered(userId, clientIp);
        sessions.revokeAll(user.getId());
    }

    private static AuthenticatedUser principal(User user, boolean twoFactor) {
        return new AuthenticatedUser(user.getId(), user.isPlatformAdmin(), twoFactor);
    }

    /** A validated sign-up; {@code email} may be null only when the code went to the phone. */
    record SignUp(String userId, String name, PhoneNumber phone, EmailAddress email, String password, String locale,
            boolean codeSentToPhone, String code) {
    }
}
