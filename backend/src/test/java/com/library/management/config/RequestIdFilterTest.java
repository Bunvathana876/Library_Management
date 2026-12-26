package com.library.management.config;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class RequestIdFilterTest {

    private final RequestIdFilter filter = new RequestIdFilter();

    @Test
    void generatesUuidWhenMissingAndClearsMdcAfterRequest() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/books");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> observedMdc = new AtomicReference<>();

        filter.doFilter(request, response, (req, res) -> observedMdc.set(MDC.get(RequestIdFilter.MDC_KEY)));

        String header = response.getHeader(RequestIdFilter.REQUEST_ID_HEADER);
        assertNotNull(header);
        assertEquals(header, observedMdc.get());
        assertNull(MDC.get(RequestIdFilter.MDC_KEY));
    }

    @Test
    void preservesValidCallerRequestIdAndRejectsUnsafeHeaderValues() throws Exception {
        MockHttpServletRequest validReq = new MockHttpServletRequest("GET", "/api/books");
        validReq.addHeader(RequestIdFilter.REQUEST_ID_HEADER, "req-2026_abc.1");
        MockHttpServletResponse validRes = new MockHttpServletResponse();

        filter.doFilter(validReq, validRes, (req, res) -> {});
        assertEquals("req-2026_abc.1", validRes.getHeader(RequestIdFilter.REQUEST_ID_HEADER));

        MockHttpServletRequest unsafeReq = new MockHttpServletRequest("GET", "/api/books");
        unsafeReq.addHeader(RequestIdFilter.REQUEST_ID_HEADER, "bad\r\nforged-log-line");
        MockHttpServletResponse unsafeRes = new MockHttpServletResponse();

        filter.doFilter(unsafeReq, unsafeRes, (req, res) -> {});
        String replaced = unsafeRes.getHeader(RequestIdFilter.REQUEST_ID_HEADER);
        assertNotNull(replaced);
        assertNotEquals("bad\r\nforged-log-line", replaced);
        assertFalse(replaced.contains("\n"));
    }

    @Test
    void clearsMdcEvenWhenDownstreamThrows() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/books");
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain failingChain = (req, res) -> {
            assertNotNull(MDC.get(RequestIdFilter.MDC_KEY));
            throw new IllegalStateException("boom");
        };

        assertThrows(IllegalStateException.class, () -> filter.doFilter(request, response, failingChain));
        assertNull(MDC.get(RequestIdFilter.MDC_KEY));
    }
}
