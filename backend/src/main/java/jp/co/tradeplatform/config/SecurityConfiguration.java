package jp.co.tradeplatform.config;

import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.LockedException;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfException;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RestController;

@Configuration
@EnableMethodSecurity
public class SecurityConfiguration {
  @Bean
  PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder(12);
  }

  @Bean
  UserDetailsService users(JdbcTemplate jdbc) {
    return username ->
        jdbc.query(
            "SELECT user_id,password_hash,role_code,enabled_flg,locked_until > CURRENT_TIMESTAMP AS"
                + " locked FROM m_user WHERE user_id=?",
            rs -> {
              if (!rs.next()) throw new UsernameNotFoundException("Unknown user");
              return User.withUsername(rs.getString(1))
                  .password(rs.getString(2))
                  .roles(rs.getString(3))
                  .disabled(!rs.getBoolean(4))
                  .accountLocked(rs.getBoolean(5))
                  .build();
            },
            username);
  }

  @Bean
  SecurityFilterChain filterChain(
      HttpSecurity http, JdbcTemplate jdbc, @Value("${server.servlet.session.cookie.secure}") boolean secure)
      throws Exception {
    var csrfCookies = CookieCsrfTokenRepository.withHttpOnlyFalse();
    if (secure) csrfCookies.setCookieCustomizer(cookie -> cookie.secure(true));
    return http.csrf(c -> c.csrfTokenRepository(csrfCookies))
        .authorizeHttpRequests(
            a ->
                a.requestMatchers("/api/auth/csrf", "/actuator/health")
                    .permitAll()
                    .anyRequest()
                    .authenticated())
        .formLogin(
            f ->
                f.loginProcessingUrl("/api/auth/login")
                    .successHandler(
                        (req, res, auth) -> {
                          jdbc.update(
                              "UPDATE m_user SET"
                                  + " failed_count=0,locked_until=NULL,last_login_at=CURRENT_TIMESTAMP"
                                  + " WHERE user_id=?",
                              auth.getName());
                          req.getSession()
                              .setAttribute(
                                  AccountStateFilter.VERSION,
                                  jdbc.queryForObject(
                                      "SELECT auth_version FROM m_user WHERE user_id=?",
                                      Long.class,
                                      auth.getName()));
                          res.setContentType("application/json;charset=UTF-8");
                          res.getWriter().write("{\"ok\":true}");
                        })
                    .failureHandler(
                        (req, res, e) -> {
                          boolean locked = e instanceof LockedException;
                          if (e instanceof BadCredentialsException) {
                            locked =
                                !jdbc
                                    .queryForList(
                                        """
                                        UPDATE m_user SET failed_count=CASE WHEN locked_until IS NOT NULL THEN 1 ELSE LEAST(failed_count+1,999) END,
                                          locked_until=CASE WHEN locked_until IS NULL AND failed_count>=2 THEN CURRENT_TIMESTAMP+INTERVAL '3 minutes' ELSE NULL END
                                        WHERE user_id=? AND enabled_flg AND (locked_until IS NULL OR locked_until<=CURRENT_TIMESTAMP)
                                        RETURNING locked_until
                                        """,
                                        req.getParameter("username"))
                                    .stream()
                                    .allMatch(r -> r.get("locked_until") == null);
                          }
                          String message =
                              locked
                                  ? "連続して3回失敗したため、3分間ログインできません。しばらくしてから再度お試しください"
                                  : "ユーザー名またはパスワードが正しくありません。3回連続で失敗すると3分間ログインできなくなります";
                          res.setStatus(401);
                          res.setContentType("application/json;charset=UTF-8");
                          res.getWriter().write("{\"error\":\"" + message + "\"}");
                        }))
        .logout(
            l ->
                l.logoutUrl("/api/auth/logout")
                    .logoutSuccessHandler(
                        (req, res, auth) -> {
                          res.setContentType("application/json;charset=UTF-8");
                          res.getWriter().write("{\"ok\":true}");
                        }))
        .exceptionHandling(
            e ->
                e.authenticationEntryPoint(
                        (req, res, ex) -> {
                          res.setStatus(401);
                          res.setContentType("application/json;charset=UTF-8");
                          res.getWriter().write("{\"error\":\"セッションが切れました。再度ログインしてください\"}");
                        })
                    .accessDeniedHandler(
                        (req, res, ex) -> {
                          boolean csrf = ex instanceof CsrfException;
                          res.setStatus(403);
                          res.setContentType("application/json;charset=UTF-8");
                          res.getWriter()
                              .write(
                                  csrf
                                      ? "{\"error\":\"画面の認証情報を更新してください\",\"code\":\"CSRF_INVALID\"}"
                                      : "{\"error\":\"この操作を行う権限がありません\"}");
                        }))
        .headers(h -> h.frameOptions(f -> f.sameOrigin()))
        .addFilterAfter(new AccountStateFilter(jdbc), AnonymousAuthenticationFilter.class)
        .build();
  }

  @RestController
  static class AuthController {
    private final ImportPermission permission;
    private final JdbcTemplate jdbc;

    AuthController(ImportPermission permission, JdbcTemplate jdbc) {
      this.permission = permission;
      this.jdbc = jdbc;
    }

    @GetMapping("/api/auth/csrf")
    public Map<String, String> csrf(@RequestAttribute("_csrf") CsrfToken token) {
      return Map.of("token", token.getToken(), "header", token.getHeaderName());
    }

    @GetMapping("/api/auth/me")
    public Map<String, Object> me(Authentication a) {
      return Map.of(
          "username",
          a.getName(),
          "roles",
          a.getAuthorities().stream().map(Object::toString).toList(),
          "permissions",
          permission.allowed(a) ? List.of("DATA_IMPORT") : List.of(),
          "mustChangePassword",
          Boolean.TRUE.equals(
              jdbc.queryForObject(
                  "SELECT must_change_password FROM m_user WHERE user_id=?",
                  Boolean.class,
                  a.getName())));
    }
  }
}
