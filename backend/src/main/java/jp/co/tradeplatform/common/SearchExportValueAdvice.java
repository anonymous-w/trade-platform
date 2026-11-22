package jp.co.tradeplatform.common;

import java.math.BigDecimal;
import java.util.*;
import org.springframework.core.MethodParameter;
import org.springframework.http.*;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.*;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;

/** Export-only numeric strings prevent JavaScript rounding. Normal list responses are unchanged. */
@ControllerAdvice
public class SearchExportValueAdvice implements ResponseBodyAdvice<Object> {
  private static final Set<String> PATHS =
      Set.of(
          "/api/business-exports",
          "/api/deadlines",
          "/api/exports",
          "/api/sales",
          "/api/containers",
          "/api/packing-sources",
          "/api/business-records/deleted");

  public boolean supports(
      MethodParameter returnType, Class<? extends HttpMessageConverter<?>> converterType) {
    return true;
  }

  public Object beforeBodyWrite(
      Object body,
      MethodParameter returnType,
      MediaType contentType,
      Class<? extends HttpMessageConverter<?>> converterType,
      ServerHttpRequest request,
      ServerHttpResponse response) {
    if (!"text".equals(request.getHeaders().getFirst("X-Export-Values"))
        || !PATHS.contains(request.getURI().getPath())
        || !(body instanceof Map<?, ?> data)
        || !(data.get("rows") instanceof List<?> rows)) return body;
    Map<Object, Object> output = new LinkedHashMap<>(data);
    output.put("rows", asText(rows));
    return output;
  }

  static Object asText(Object value) {
    if (value instanceof BigDecimal number) return number.toPlainString();
    if (value instanceof Number number) return number.toString();
    if (value instanceof Map<?, ?> map) {
      Map<Object, Object> result = new LinkedHashMap<>();
      map.forEach((key, item) -> result.put(key, asText(item)));
      return result;
    }
    if (value instanceof List<?> list)
      return list.stream().map(SearchExportValueAdvice::asText).toList();
    return value;
  }
}
