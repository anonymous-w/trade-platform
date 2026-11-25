package jp.co.tradeplatform.config;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Keeps existing form-login/session handling; revokes obsolete account sessions on the next API
 * request.
 */
public class AccountStateFilter extends OncePerRequestFilter {
  public static final String VERSION = "trade.account.version";
  // Until a required password change is done, only these API calls are allowed.
  private static final java.util.Set<String> PASSWORD_CHANGE_PATHS =
      java.util.Set.of("/api/auth/me", "/api/auth/csrf", "/api/auth/password", "/api/auth/logout");
  private final JdbcTemplate db;

  public AccountStateFilter(JdbcTemplate db) {
    this.db = db;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    var authentication = SecurityContextHolder.getContext().getAuthentication();
    if (request.getRequestURI().startsWith("/api/")
        && authentication != null
        && authentication.isAuthenticated()
        && !(authentication instanceof AnonymousAuthenticationToken)) {
      var accounts =
          db.queryForList(
              "SELECT enabled_flg,role_code,auth_version,must_change_password FROM m_user WHERE"
                  + " user_id=?",
              authentication.getName());
      var session = request.getSession(false);
      Object version = session == null ? null : session.getAttribute(VERSION);
      boolean valid =
          !accounts.isEmpty()
              && Boolean.TRUE.equals(accounts.getFirst().get("enabled_flg"))
              && version instanceof Number
              && ((Number) version).longValue()
                  == ((Number) accounts.getFirst().get("auth_version")).longValue()
              && authentication.getAuthorities().stream()
                  .anyMatch(
                      a -> a.getAuthority().equals("ROLE_" + accounts.getFirst().get("role_code")));
      if (!valid) {
        if (session != null) session.invalidate();
        SecurityContextHolder.clearContext();
        response.setStatus(401);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"error\":\"アカウント情報が変更されました。再度ログインしてください\"}");
        return;
      }
      if (Boolean.TRUE.equals(accounts.getFirst().get("must_change_password"))
          && !PASSWORD_CHANGE_PATHS.contains(request.getRequestURI())
          && !request.getRequestURI().startsWith("/api/notifications")) {
        response.setStatus(403);
        response.setContentType("application/json;charset=UTF-8");
        response
            .getWriter()
            .write("{\"error\":\"パスワードを変更してください\",\"code\":\"PASSWORD_CHANGE_REQUIRED\"}");
        return;
      }
    }
    chain.doFilter(request, response);
  }
}
