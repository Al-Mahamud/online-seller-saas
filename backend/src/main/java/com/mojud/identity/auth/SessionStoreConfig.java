package com.mojud.identity.auth;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.session.jdbc.PostgreSqlJdbcIndexedSessionRepositoryCustomizer;

/**
 * Sessions live in PostgreSQL (spring_session tables, V4). Two requests from one browser at once,
 * like a double click, each load the session and may each add the same new value to it. Both
 * then insert it, and the second insert broke on the table's key: a 500 for the user. Spring
 * Session's PostgreSQL customizer makes that insert an upsert, so the later value wins.
 */
@Configuration
class SessionStoreConfig {

    @Bean
    PostgreSqlJdbcIndexedSessionRepositoryCustomizer sessionAttributesUpsert() {
        return new PostgreSqlJdbcIndexedSessionRepositoryCustomizer();
    }
}
