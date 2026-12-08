package com.mojud.identity.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.mojud.support.IntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;

@IntegrationTest
class SessionStoreTests {

    @Autowired
    private JdbcIndexedSessionRepository sessions;

    /**
     * Two requests at once on one session, made certain: each has its own copy, and each adds the
     * same new value. Before the upsert, the second save failed on spring_session_attributes_pk.
     */
    @Test
    void twoCopiesOfASessionCanAddTheSameValue() {
        assertThat(lastSavedValue(sessions)).isEqualTo("second");
    }

    private static <S extends Session> String lastSavedValue(SessionRepository<S> repository) {
        S session = repository.createSession();
        repository.save(session);
        S first = repository.findById(session.getId());
        S second = repository.findById(session.getId());

        first.setAttribute("business", "first");
        second.setAttribute("business", "second");
        repository.save(first);
        repository.save(second);

        String saved = repository.findById(session.getId()).getAttribute("business");
        repository.deleteById(session.getId());
        return saved;
    }
}
