// 홈페이지가 화면 파일만 공개하는지 본다(COM-WR-0206).
// Workers Builds는 체크아웃 폴더 전체(.git 포함)를 정적 파일로 올린다. 공개하지 않을 파일은 .assetsignore로 뺀다.
// 실행: node --test tests/public-files.test.mjs  · 운영 확인: SITE_URL=https://comiscom.kr node --test tests/public-files.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;

// 공개하는 화면 파일. 이 밖의 추적 파일은 모두 .assetsignore로 빠져야 한다.
const PUBLIC = [/^index\.html$/, /^css\//, /^js\//, /^gpx\/(?!.*\.md$)/];

// .assetsignore를 gitignore 규칙(wrangler가 쓰는 방식)으로 읽는다: 줄 끝 '/'는 폴더, '/'가 없으면 어느 깊이든, 앞 '/'는 루트 기준
function loadIgnore() {
  const file = `${ROOT}.assetsignore`;
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}
function toRegex(pattern) {
  let p = pattern, dirOnly = false;
  if (p.endsWith("/")) { dirOnly = true; p = p.slice(0, -1); }
  const anchored = p.startsWith("/") || p.includes("/");
  p = p.replace(/^\//, "");
  const body = p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*");
  const head = anchored ? "^" : "(^|/)";
  return new RegExp(head + body + (dirOnly ? "/" : "(/|$)"));
}
function ignored(path, patterns) {
  return patterns.some((p) => toRegex(p).test(path));
}

test("저장소 파일과 .git은 .assetsignore로 빠지고 화면 파일은 남는다", () => {
  const patterns = loadIgnore();
  const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
  // Cloudflare 체크아웃에는 .git 폴더가 있다(추적 파일이 아님)
  const files = [...tracked, ".git/config", ".git/HEAD", ".git/index"];
  const leaked = files.filter((f) => !PUBLIC.some((r) => r.test(f)) && !ignored(f, patterns));
  assert.deepEqual(leaked, [], "공개되면 안 되는 파일");
  const dropped = files.filter((f) => PUBLIC.some((r) => r.test(f)) && ignored(f, patterns));
  assert.deepEqual(dropped, [], "빠지면 안 되는 화면 파일");
});

const SITE = process.env.SITE_URL;
test("운영: 저장소 파일은 404, 화면 파일은 200", { skip: !SITE && "SITE_URL이 없으면 건너뜀(배포 뒤 확인용)" }, async () => {
  const hidden = ["/.git/config", "/.git/HEAD", "/CLAUDE.md", "/README.md", "/.vscode/settings.json", "/docs/CLAUDE.md", "/.claude/merge-guard", "/.assetsignore", "/wrangler.jsonc"];
  const shown = ["/", "/css/style.css", "/js/main.js", "/gpx/"];
  const status = async (p) => (await fetch(SITE.replace(/\/$/, "") + p, { redirect: "follow" })).status;
  const got = {};
  for (const p of [...hidden, ...shown]) got[p] = await status(p);
  assert.deepEqual(hidden.filter((p) => got[p] !== 404).map((p) => `${p} ${got[p]}`), [], "404가 아닌 저장소 파일");
  assert.deepEqual(shown.filter((p) => got[p] !== 200).map((p) => `${p} ${got[p]}`), [], "200이 아닌 화면 파일");
});
