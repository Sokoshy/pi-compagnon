/**
 * pi-compagnon — local web dashboard server (security brick, doc/06).
 * In-process HTTP server bound to 127.0.0.1 ONLY, serving one static page
 * (dashboard/dashboard.html) plus a small JSON API over the global deck (./deck.ts).
 * Contract: tasks/p3c-server.md, doc/06-DASHBOARD-ET-SM2.md (serveur + invariants),
 * doc/08-PORTABILITE.md rules 6-7 (dashboard = universal loopback surface, zero
 * dependency, never required by herdr/hc), doc/09-ARCHITECTURE.md (session_shutdown
 * close). Erasable TypeScript only (doc/09); zero build: node:http + built-ins +
 * relative imports, one HTML page, system fonts, no CDN, no eval.
 *
 * HTTP/JSON contract — no route ever maps a URL path to the filesystem, so traversal
 * is a fixed 404 by construction:
 *   GET  /             → the page (text/html, no-store)
 *   GET  /api/health   → { app, build, lastSeen }
 *   GET  /api/stamp    → { stamp } (deck mtime; cheap poll, refreshes lastSeen)
 *   GET  /api/state    → full state WITHOUT answers, refreshes lastSeen
 *   POST /api/grade    { card_id, grade }        → deck.gradeCard
 *   POST /api/answer   { quiz_id, chosen_index } → deck.answerQuiz(source "dashboard");
 *                        the response carries correct + answer + explanation, only then
 *   POST /api/reveal   { card_id }               → { card_id, back } (flashcard back,
 *                        explicit "show answer" only; 404 unknown card)
 *   404 unknown route · 403 foreign Host / cross-site Origin · 400 invalid JSON ·
 *   POST body > 1 Mo → socket destroyed, no response at all.
 *
 * Port / auto-open rules: port = config.dashboard.port (default 4747), scanning
 * PORT_SCAN ports when busy; a same-BUILD server on a scanned port is reused, never
 * duplicated (never mix versions); server.unref() + idempotent stop() on
 * session_shutdown — the session never waits on the dashboard, start() never throws.
 *
 * Anti-leak invariants (doc/06):
 *  1. bind loopback only — listen(port, "127.0.0.1"), never 0.0.0.0;
 *  2. port = config.dashboard.port + scan of PORT_SCAN ports when busy;
 *  3. grading is server-side ONLY: POST /api/answer is the single grading path;
 *  4. the correct answer never leaves the server before the learner answered:
 *     /api/state exposes the quiz pool WITHOUT answerIndex and `reveal` appears only
 *     once a correct attempt exists (a miss stays a real retry); flashcard backs are
 *     stripped from /api/state and served only by POST /api/reveal;
 *  5. every POST checks Origin host == Host (403 otherwise), and the Host header is
 *     allowlisted on EVERY route (DNS rebinding);
 *  6. the session never waits on the dashboard: start() is async, never throws, the
 *     server is unref'd — it cannot keep pi alive.
 */

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadConfig } from "./config.ts";
import {
	answerQuiz,
	deckFilePath,
	dueCards,
	gradeCard,
	liveLessons,
	loadDeck,
	progress,
	type Card,
	type DeckData,
	type Grade,
} from "./deck.ts";

/** App id reported by /api/health. */
export const APP_ID = "pi-compagnon";
/** Loopback only — invariant 1. */
const HOST = "127.0.0.1";
/** How many ports are scanned when the configured one is busy (invariant 2). */
const PORT_SCAN = 10;
/** POST body cap: bigger → socket destroyed, no response at all. */
const MAX_BODY_BYTES = 1_000_000;
/** A viewer tab polled less than 10 s ago (viewerActive). */
const VIEWER_WINDOW_MS = 10_000;
/** Timeout of the health probe used while scanning ports. */
const HEALTH_TIMEOUT_MS = 800;

export interface DashboardOptions {
	/** `~/.compagnon/pi` (config). */
	getDeckDir(): string;
	/** config.dashboard.port. */
	getPort(): number;
	/** dashboard/dashboard.html, read once by the caller. */
	getPage(): string;
}

export interface DashboardHandle {
	/** Starts if not already running; URL, or null on failure — NEVER throws. */
	start(): Promise<string | null>;
	url(): string | null;
	/** Idempotent close (called on session_shutdown). */
	stop(): void;
	viewerActive(): Promise<boolean>;
}

/** One quiz of the /api/state pool — WITHOUT answerIndex (invariant 4). */
interface QuizPoolItem {
	id: string;
	question: string;
	options: string[];
	tags: string[];
	kind: string;
	lessonId: string;
	lesson: string;
	attempts: number;
	lastAt: number | null;
	firstCorrect: boolean | null;
	lastCorrect: boolean | null;
	/** Answer + explanation, present ONLY after a correct attempt exists. */
	reveal: { answer: string; explanation: string } | null;
}

/** A due card as /api/state exposes it — the back is stripped (invariant 4). */
type DueCardView = Omit<Card, "back"> & { back: null; lesson: string };

interface Running {
	server: http.Server;
	url: string;
	port: number;
}

interface HealthInfo {
	app: string;
	build: string;
	lastSeen: number;
}

interface BodyResult {
	ok: boolean;
	tooLarge: boolean;
	value?: unknown;
}

/** GET /api/health on a port, like lwc's probe. null when nobody answers. */
function probeHealth(port: number): Promise<HealthInfo | null> {
	return new Promise((resolve) => {
		const req = http.get({ host: HOST, port, path: "/api/health", timeout: HEALTH_TIMEOUT_MS }, (res) => {
			let data = "";
			res.on("data", (chunk: Buffer) => {
				data += chunk;
			});
			res.on("end", () => {
				try {
					const parsed = JSON.parse(data) as Partial<HealthInfo>;
					resolve(parsed && typeof parsed.app === "string" ? (parsed as HealthInfo) : null);
				} catch {
					resolve(null);
				}
			});
		});
		req.on("timeout", () => req.destroy());
		req.on("error", () => resolve(null));
	});
}

/** listen() on 127.0.0.1 only; resolves false instead of throwing. */
function listenLoopback(server: http.Server, port: number): Promise<boolean> {
	return new Promise((resolve) => {
		const onError = () => {
			server.off("listening", onListening);
			resolve(false);
		};
		const onListening = () => {
			server.off("error", onError);
			resolve(true);
		};
		server.once("error", onError);
		server.once("listening", onListening);
		server.listen(port, HOST);
	});
}

/**
 * Create the dashboard handle. Starting is lazy and asynchronous (invariant 6):
 * nothing listens until start() is called, and the factory itself opens no socket,
 * no timer, no watcher (pi docs §Long-lived resources and shutdown).
 */
export function createDashboard(opts: DashboardOptions): DashboardHandle {
	let running: Running | null = null;
	// Set when start() reused another session's server (same BUILD): we do not
	// own it, stop() must not close it, but url()/viewerActive() still report it.
	let reusedUrl: string | null = null;
	let lastSeen = 0;
	let pageCache: string | null = null;
	let buildCache: string | null = null;
	/** The page, read once — getPage() first, module-relative dashboard.html as fallback. */
	function readPage(): string {
		if (pageCache != null) return pageCache;
		let page = "";
		try {
			page = String(opts.getPage() ?? "");
		} catch {
			page = "";
		}
		if (page.length === 0) {
			try {
				const here = path.dirname(fileURLToPath(import.meta.url));
				page = fs.readFileSync(path.join(here, "..", "dashboard", "dashboard.html"), "utf8");
			} catch {
				page = "";
			}
		}
		pageCache = page;
		return page;
	}

	/** BUILD fingerprint (page + this server's source): a session running newer code never reuses an older dashboard. */
	function buildFingerprint(): string {
		if (buildCache != null) return buildCache;
		const hash = crypto.createHash("sha1");
		hash.update(readPage());
		try {
			hash.update(fs.readFileSync(fileURLToPath(import.meta.url)));
		} catch {
			hash.update(APP_ID);
		}
		const value = hash.digest("hex").slice(0, 12);
		buildCache = value;
		return value;
	}

	/** Deck mtime — changes whenever the deck (or the agent activity in it) does. */
	function stamp(): number {
		try {
			return fs.statSync(deckFilePath(opts.getDeckDir())).mtimeMs;
		} catch {
			return 0;
		}
	}

	function send(res: http.ServerResponse, status: number, body: unknown, type = "application/json"): void {
		const headers: Record<string, string> = { "Content-Type": type, "Cache-Control": "no-store" };
		if (type.startsWith("text/html")) {
			// Defense in depth: even if a value ever slipped through escaping, nothing can
			// be fetched from another origin.
			headers["Content-Security-Policy"] =
				"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'";
		}
		try {
			res.writeHead(status, headers);
			res.end(type === "application/json" ? JSON.stringify(body) : body);
		} catch {
			/* socket already gone */
		}
	}

	/** Read a POST body; > 1 Mo destroys the socket (no response at all). */
	function readBody(req: http.IncomingMessage): Promise<BodyResult> {
		return new Promise((resolve) => {
			// Decode ONCE, at the end: per-chunk `data += chunk` turned a multi-byte char split
			// by TCP (« é » = C3 A9 between two chunks) into U+FFFD, so JSON.parse failed (400).
			const chunks: Buffer[] = [];
			let size = 0;
			let tooLarge = false;
			req.on("data", (chunk: Buffer) => {
				if (tooLarge) return;
				chunks.push(chunk);
				size += chunk.length;
				if (size > MAX_BODY_BYTES) {
					tooLarge = true;
					chunks.length = 0;
					req.destroy();
				}
			});
			req.on("end", () => {
				if (tooLarge) return resolve({ ok: false, tooLarge: true });
				try {
					const data = chunks.length > 0 ? Buffer.concat(chunks).toString("utf8") : "";
					resolve({ ok: true, tooLarge: false, value: data ? JSON.parse(data) : {} });
				} catch {
					resolve({ ok: false, tooLarge: false });
				}
			});
			req.on("error", () => resolve({ ok: false, tooLarge }));
			// A client closing cleanly mid-body fires `close` with neither `end` nor `error`:
			// resolve anyway (the async frame would hang). Double resolve is a no-op.
			req.on("close", () => resolve({ ok: false, tooLarge: tooLarge }));
		});
	}

	/** The quiz pool WITHOUT the answer index — grading happens server-side. */
	function quizPool(db: DeckData): QuizPoolItem[] {
		return db.quizzes.map((q) => {
			const last = q.attempts[q.attempts.length - 1];
			return {
				id: q.id,
				question: q.question,
				options: q.options,
				tags: q.tags,
				kind: q.kind,
				lessonId: q.lessonId,
				lesson: db.lessons.find((l) => l.id === q.lessonId)?.title ?? "",
				attempts: q.attempts.length,
				lastAt: last ? last.at : null,
				firstCorrect: q.attempts.length > 0 ? q.attempts[0].correct : null,
				lastCorrect: last ? last.correct : null,
				// Anti-leak: the answer is sent only once the learner got it right; a miss stays a real retry.
				reveal: last && last.correct ? { answer: q.options[q.answerIndex], explanation: q.explanation } : null,
			};
		});
	}

	/** Full state for the page — never contains an answer before it is earned. */
	function state(): unknown {
		const dir = opts.getDeckDir();
		const db = loadDeck(dir);
		const mode = loadConfig().mode; // config.ts owns mode; merge for the page
		return {
			stamp: stamp(),
			mode,
			lives: liveLessons(dir),
			progress: { ...progress(dir), mode },
			// Flashcard backs are stripped here; POST /api/reveal serves them
			// one by one, after the explicit "show answer" action (invariant 4).
			due: dueCards(dir, { limit: 100 }).map((c): DueCardView => ({ ...c, back: null })),
			quizzes: quizPool(db),
			lessons: db.lessons.slice().reverse(),
		};
	}

	async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
		// DNS rebinding sends a controlled Host header, so the Origin==Host check alone is
		// bypassable: allowlist the Host on EVERY route before anything is served.
		{
			const port = running?.port ?? opts.getPort();
			const host = String(req.headers.host ?? "");
			if (host !== `${HOST}:${port}` && host !== `localhost:${port}`) {
				return send(res, 403, { error: "forbidden host" });
			}
		}
		let url: URL;
		try {
			url = new URL(req.url ?? "/", `http://${HOST}`);
		} catch {
			return send(res, 400, { error: "bad request" });
		}
		try {
			if (req.method === "GET" && url.pathname === "/") {
				return send(res, 200, readPage(), "text/html; charset=utf-8");
			}
			if (req.method === "GET" && url.pathname === "/api/health") {
				return send(res, 200, { app: APP_ID, build: buildFingerprint(), lastSeen });
			}
			// Cheap poll: the page asks for the stamp and refetches state only on change.
			if (req.method === "GET" && url.pathname === "/api/stamp") {
				lastSeen = Date.now();
				return send(res, 200, { stamp: stamp() });
			}
			if (req.method === "GET" && url.pathname === "/api/state") {
				lastSeen = Date.now();
				return send(res, 200, state());
			}
			if (req.method === "POST") {
				// Cross-site writes are rejected: browsers always send Origin on POST.
				const origin = req.headers.origin;
				if (typeof origin === "string" && origin !== "") {
					let originHost: string | null = null;
					try {
						originHost = new URL(origin).host;
					} catch {
						originHost = null;
					}
					if (originHost === null || originHost !== req.headers.host) {
						return send(res, 403, { error: "forbidden" });
					}
				}
				const body = await readBody(req);
				if (body.tooLarge) return; // socket destroyed: no response at all
				if (!body.ok) return send(res, 400, { error: "invalid JSON" });
				const data = (body.value ?? {}) as Record<string, unknown>;
				const dir = opts.getDeckDir();
				if (url.pathname === "/api/grade") {
					// Grading is server-side (invariant 3).
					return send(res, 200, gradeCard(dir, {
						card_id: typeof data.card_id === "string" ? data.card_id : "",
						grade: data.grade as Grade,
					}));
				}
				if (url.pathname === "/api/answer") {
					// The ONLY grading path for dashboard answers; the response carries
					// correct + the right answer + explanation — at this moment only.
					return send(res, 200, answerQuiz(dir, {
						quiz_id: typeof data.quiz_id === "string" ? data.quiz_id : "",
						chosen_index: typeof data.chosen_index === "number" ? data.chosen_index : Number.NaN,
						source: "dashboard",
					}));
				}
				if (url.pathname === "/api/reveal") {
					// Flashcard back, after the explicit "show answer" action only.
					const cardId = typeof data.card_id === "string" ? data.card_id : "";
					const card = loadDeck(dir).cards.find((c) => c.id === cardId);
					if (!card) return send(res, 404, { error: "not found" });
					return send(res, 200, { card_id: card.id, back: card.back });
				}
				return send(res, 404, { error: "not found" });
			}
			// No route maps a URL path to the filesystem: traversal is a fixed 404.
			return send(res, 404, { error: "not found" });
		} catch (error) {
			// A server error must never crash pi.
			return send(res, 400, { error: error instanceof Error ? error.message : String(error) });
		}
	}

	let startPromise: Promise<string | null> | null = null;
	/** Concurrent callers share one start: never two servers on port/port+1. */
	function start(): Promise<string | null> {
		if (!startPromise) startPromise = startOnce().finally(() => { startPromise = null; });
		return startPromise;
	}
	async function startOnce(): Promise<string | null> {
		try {
			if (running) return running.url;
			const base = opts.getPort();
			if (!Number.isInteger(base) || base < 1 || base > 65535) return null;
			const myBuild = buildFingerprint();
			for (let port = base; port < base + PORT_SCAN && port <= 65535; port += 1) {
				try {
					const other = await probeHealth(port);
					if (other && other.app === APP_ID && other.build === myBuild) {
						// Another session already serves this exact build: reuse it,
						// never start a second one (never mix versions either).
						reusedUrl = `http://${HOST}:${port}/`;
						return reusedUrl;
					}
					const server = http.createServer((req, res) => {
						void handle(req, res);
					});
					const ok = await listenLoopback(server, port);
					if (ok) {
						server.unref(); // never keep the pi process alive just for the dashboard
						running = { server, url: `http://${HOST}:${port}/`, port };
						return running.url;
					}
				} catch {
				}
			}
			return null;
		} catch {
			return null; // start() NEVER throws
		}
	}

	function url(): string | null {
		return running ? running.url : reusedUrl;
	}

	function stop(): void {
		const current = running;
		running = null;
		reusedUrl = null;
		if (!current) return; // idempotent
		try {
			current.server.close();
		} catch {
			/* already closed */
		}
		try {
			current.server.closeAllConnections();
		} catch {
			/* older node: close() alone is enough */
		}
	}

	async function viewerActive(): Promise<boolean> {
		try {
			if (running) return Date.now() - lastSeen < VIEWER_WINDOW_MS;
			if (reusedUrl) {
				// We reuse another session's server: ask IT whether a tab polled recently.
				const port = Number(new URL(reusedUrl).port);
				const health = await probeHealth(port);
				return health != null && health.app === APP_ID && Date.now() - health.lastSeen < VIEWER_WINDOW_MS;
			}
			return false;
		} catch {
			return false;
		}
	}

	return { start, url, stop, viewerActive };
}

/**
 * Should the system browser open the dashboard URL right now?
 * - "open"     → openBrowser(url);
 * - "url-only" → headless / already served: deliver the URL as text only (doc/06).
 */
export type BrowserOpenDecision = "open" | "url-only";

export interface BrowserOpenOptions {
	/** `config.dashboard.autoOpen` (persisted, default false). */
	autoOpen: boolean;
	/** `ctx.mode`: "tui" | "rpc" | "print" | "json". */
	mode: string;
	/** `ctx.hasUI` — false in print/json: no local browser to open. */
	hasUI: boolean;
	/** Auto-open fires once per session (index.ts flag). */
	alreadyOpened: boolean;
	/** A viewer tab polled /api/stamp or /api/state less than 10 s ago. */
	viewerActive: boolean;
	/** true for the explicit `/compagnon dashboard open` command. */
	explicit: boolean;
}

/**
 * Pure decision (unit-tested, no pi import): should the browser open now?
 * - explicit `/compagnon dashboard open`: open whenever a UI exists (tui, or rpc with
 *   UI), regardless of autoOpen; print/json stay url-only.
 * - automatic (session start): only when autoOpen is on, in TUI, once per session, and
 *   no viewer tab is already polling the server.
 */
export function resolveBrowserOpen(opts: BrowserOpenOptions): BrowserOpenDecision {
	if (!opts.hasUI) return "url-only";
	if (opts.explicit) return "open";
	if (opts.autoOpen && opts.mode === "tui" && !opts.alreadyOpened && !opts.viewerActive) return "open";
	return "url-only";
}

export type DashboardCommand =
	| { kind: "show" }
	| { kind: "open" }
	| { kind: "auto-open"; value: boolean }
	| { kind: "usage" };

/** Pure parse of `/compagnon dashboard …` (unit-tested; no pi import). */
export function parseDashboardCommand(args: string[]): DashboardCommand {
	if (args.length === 0) return { kind: "show" };
	if (args[0] === "open") return args.length === 1 ? { kind: "open" } : { kind: "usage" };
	if (args[0] === "auto-open") {
		if (args.length !== 2) return { kind: "usage" };
		if (args[1] === "on") return { kind: "auto-open", value: true };
		if (args[1] === "off") return { kind: "auto-open", value: false };
	}
	return { kind: "usage" };
}

/**
 * Open the dashboard in the system browser: detached, never blocking. Returns false
 * only when the spawn itself fails.
 */
export function openBrowser(url: string): boolean {
	try {
		// Defense in depth: only a loopback dashboard URL may reach the spawn —
		// win32 goes through cmd.exe, any other URL would be shell-interpreted.
		if (!/^https?:\/\/127\.0\.0\.1:\d+\/$/.test(url)) return false;
		const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
		const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
		const child = spawn(cmd, args, { stdio: "ignore", detached: true });
		child.on("error", () => {
			/* xdg-open missing etc.: the URL is still shown in the widget */
		});
		child.unref();
		return true;
	} catch {
		return false;
	}
}
