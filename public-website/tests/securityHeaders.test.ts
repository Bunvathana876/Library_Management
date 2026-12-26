import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(repoRoot, relativePath), "utf8");
}

function serverBlocksForHost(config: string, hostToken: string): string {
  const blocks = config.split(/\bserver\s*\{/);
  return blocks.filter((block) => block.includes(hostToken)).join("\n");
}

describe("production security headers, CSP, theme-init, and Nginx hardening", () => {
  it("loads /theme-init.js externally in frontend/index.html with zero inline script bodies", () => {
    const html = readRepoFile("frontend/index.html");
    expect(html).toContain('<script src="/theme-init.js"></script>');
    expect(html).not.toContain("fonts.googleapis.com");
    expect(html).not.toContain("fonts.gstatic.com");

    const scriptTags = Array.from(html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi));
    expect(scriptTags.length).toBeGreaterThan(0);
    for (const [, attrs, body] of scriptTags) {
      expect(attrs).toMatch(/\bsrc=/i);
      expect(body.trim()).toBe("");
    }
  });

  it("hardens frontend/nginx.conf with strict CSP, Permissions-Policy, X-Robots-Tag, and gzip", () => {
    const nginxConf = readRepoFile("frontend/nginx.conf");

    expect(nginxConf).toContain("gzip on;");
    expect(nginxConf).toContain("X-Robots-Tag");
    expect(nginxConf).toContain("Permissions-Policy");

    const cspMatch = nginxConf.match(/Content-Security-Policy\s+"([^"]+)"/);
    expect(cspMatch).not.toBeNull();
    const csp = cspMatch![1];
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).not.toContain("fonts.googleapis.com");
    expect(csp).not.toContain("fonts.gstatic.com");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });

  it("hardens deploy/production.nginx.conf.template across HTTP redirect, TLS defaults, Member host, and Public host", () => {
    const template = readRepoFile("deploy/production.nginx.conf.template");

    expect(template).toContain("return 421;");
    expect(template).toContain("/.well-known/acme-challenge/");
    expect(template).toContain("return 301 https://$host$https_port_suffix$request_uri;");
    expect(template).toContain("http2 on;");
    expect(template).toContain("ssl_protocols TLSv1.2 TLSv1.3;");
    expect(template).toContain("ssl_session_tickets off;");
    expect(template).toContain("gzip on;");
    expect(template).toContain("proxy_http_version 1.1;");
    expect(template).toContain("Strict-Transport-Security");

    const memberBlock = serverBlocksForHost(template, "${MEMBER_HOST}");
    expect(memberBlock).toContain("X-Robots-Tag");
    expect(memberBlock).toContain("Permissions-Policy");
    expect(memberBlock).toMatch(/Permissions-Policy[^;\n]*camera=\(self\)/);
    const memberCsp = memberBlock.match(/Content-Security-Policy\s+"([^"]+)"/);
    expect(memberCsp).not.toBeNull();
    expect(memberCsp![1]).toContain("script-src 'self'");
    expect(memberCsp![1]).toContain("font-src 'self'");
    expect(memberCsp![1]).not.toContain("fonts.googleapis.com");
    expect(memberCsp![1]).not.toContain("fonts.gstatic.com");
    expect(memberCsp![1]).not.toMatch(/script-src[^;]*'unsafe-inline'/);

    const publicBlock = serverBlocksForHost(template, "${PUBLIC_HOST}");
    expect(publicBlock).toMatch(/Permissions-Policy[^;\n]*camera=\(\)/);
    const publicCsp = publicBlock.match(/Content-Security-Policy\s+"([^"]+)"/);
    expect(publicCsp).not.toBeNull();
    expect(publicCsp![1]).toContain("script-src 'self'");
    expect(publicCsp![1]).not.toMatch(/script-src[^;]*'unsafe-inline'/);

    const hiddenHeaders = Array.from(publicBlock.matchAll(/proxy_hide_header\s+([^;\s]+);/g)).map(
      (match) => match[1],
    );
    expect(hiddenHeaders.length).toBe(6);
  });
});
