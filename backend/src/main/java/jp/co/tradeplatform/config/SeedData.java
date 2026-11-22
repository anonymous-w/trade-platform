package jp.co.tradeplatform.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class SeedData implements ApplicationRunner {
  private final JdbcTemplate jdbc;
  private final PasswordEncoder encoder;

  @Value("${app.admin-user}")
  String username;

  @Value("${app.admin-password}")
  String password;

  public SeedData(JdbcTemplate jdbc, PasswordEncoder encoder) {
    this.jdbc = jdbc;
    this.encoder = encoder;
  }

  @Transactional
  @Override
  public void run(ApplicationArguments args) {
    Integer count = jdbc.queryForObject("SELECT count(*) FROM m_user", Integer.class);
    if (count != null && count == 0) {
      if (password == null || password.length() < 12)
        throw new IllegalStateException(
            "Set ADMIN_PASSWORD (at least 12 characters) before starting an empty database");
      jdbc.update(
          "INSERT INTO m_user(user_id,user_name,password_hash,role_code) VALUES(?,?,?,'ADMIN')",
          username,
          "管理者",
          encoder.encode(password));
    }
  }
}
