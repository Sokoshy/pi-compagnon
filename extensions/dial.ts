/**
 * Autonomy dial (levels 0–5) + the level ≥ 3 shape-check — a pure module.
 * Contract: doc/05-DIAL-ET-GATE.md (§Le dial, §Le gate mécanique),
 * doc/10-PHASES-ET-CRITERES.md §Phase 2, tasks/decisions.md (config.level).
 * Constraints (doc/09-ARCHITECTURE.md): pure — `node:*` built-ins only, no pi/TypeBox
 * import, no side effect, and never throws on the data path: this module is consulted
 * on every write, so learning must never block a session (`shapeCheckAddedText`
 * fails open — ok=true on any internal error).
 */

// 1. Niveaux

export interface LevelSpec {
  n: 0 | 1 | 2 | 3 | 4 | 5;
  name: string;
  aiWrites: string;
  humanWrites: string;
  checkpoints: string;
}

/** Niveau par défaut de l'installation neuve (doc/05 : niveau 1). */
export const DEFAULT_LEVEL = 1;

/** Table des niveaux 0–5 (doc/05 §Le dial), embarquée ici : un seul fichier, aucune I/O à gérer. */
export const LEVELS: Record<number, LevelSpec> = {
  0: {
    n: 0,
    name: "off",
    aiWrites: "Rien — apprentissage désactivé (équivalent de `mode off`).",
    humanWrites: "—",
    checkpoints: "Aucun",
  },
  1: {
    n: 1,
    name: "ai-writes-validated",
    aiWrites: "Tout ; l'humain conçoit et valide chaque étape.",
    humanWrites: "Rien (l'humain conçoit et valide).",
    checkpoints: "Build, Design et Implementation complets",
  },
  2: {
    n: 2,
    name: "ai-writes-with-gaps",
    aiWrites: "Tout, avec quelques trous marqués `À COMPLÉTER (à toi)`.",
    humanWrites: "Les petits trous désignés.",
    checkpoints: "Complets (Build, Design, Implementation)",
  },
  3: {
    n: 3,
    name: "skeletons",
    aiWrites: "Squelettes, signatures, config ; jamais les corps.",
    humanWrites: "Les corps de fonctions.",
    checkpoints: "Design + review du squelette",
  },
  4: {
    n: 4,
    name: "hints-and-examples",
    aiWrites: "Hints et exemples courts (≤ 8 lignes) + review.",
    humanWrites: "Presque tout.",
    checkpoints: "Design + review pas à pas",
  },
  5: {
    n: 5,
    name: "human-writes-all",
    aiWrites: "Rien (questions, review, hints).",
    humanWrites: "Tout.",
    checkpoints: "Design + drills (`/compagnon review`)",
  },
};

/** Vrai pour un entier 0–5 (les autres valeurs viennent d'un config corrompu). */
export function isValidLevel(n: number): boolean {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 5;
}

/**
 * Borne `n` à 0–5 ; une valeur non finie (NaN, Infinity, `undefined` déguisé) retombe
 * sur le niveau par défaut : un config abîmé ne doit jamais rendre la session inutilisable.
 */
export function levelSpec(n: number): LevelSpec {
  if (typeof n !== "number" || !Number.isFinite(n)) return LEVELS[DEFAULT_LEVEL];
  const clamped = Math.min(5, Math.max(0, Math.trunc(n)));
  return LEVELS[clamped];
}

/**
 * Niveau 0 ⇔ mode off (doc/05) ; un niveau hors barème n'affirme rien → false
 * (l'appelant garde la paire telle quelle).
 */
export function levelZeroIsModeOff(level: number, mode: string): boolean {

  if (!isValidLevel(level)) return false;
  if (typeof mode !== "string") return false;
  const off = mode.trim().toLowerCase() === "off";
  return level === 0 ? off : !off;
}
/**
 * Répare la paire {level, mode} après un changement : invariant niveau 0 ⇔ mode off,
 * `winner` est le réglage que l'utilisateur vient de poser, l'autre suit.
 * Pure : mute l'objet reçu, ne touche à rien d'autre (ni pause/resume).
 */
export function syncLevelMode(cfg: { level: number; mode: string }, winner: "level" | "mode"): void {
  if (winner === "level") {
    if (cfg.level === 0) cfg.mode = "off";
    else if (cfg.mode === "off") cfg.mode = "sidecar";
  } else {
    if (cfg.mode === "off") cfg.level = 0;
    else if (cfg.level === 0) cfg.level = 1;
  }
}

// 2. Shape-check (niveaux ≥ 3)

/** Lignes de statement consécutives tolérées dans un corps avant deny. */
export const SHAPE_MAX_STATEMENTS = 3;
/** Lignes ajoutées tolérées pour un fichier markup/config (aucune notion de corps). */
export const SHAPE_MAX_FILE_LINES = 40;

export interface ShapeCheckResult {
  ok: boolean;
  reason?: string;
  suspiciousBlocks: number;
}

/**
 * Extensions jugées au nombre de lignes seulement (doc/05 : le niveau 3 autorise la
 * « config ») : un fichier de données n'a pas de corps à laisser vide.
 */
const MARKUP_EXTENSIONS: ReadonlySet<string> = new Set([
  ".json", ".yaml", ".toml", ".md", ".txt", ".html", ".css", ".env", ".csv",
  ".xml", ".ini", ".svg",
]);

/** `.ts`, `ts`, `app.TS` → `.ts` (nom de fichier accepté aussi, par tolérance). */
function normalizeExtension(fileExtension: string): string {
  if (typeof fileExtension !== "string") return "";
  const base = fileExtension.trim().toLowerCase().split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot < 0) return base === "" ? "" : `.${base}`;
  return base.slice(dot);
}

/** Ligne qui ouvre un bloc indenté (Python & co : pas d'accolades). */
const PY_BLOCK_OPEN =
  /^(?:async\s+)?(?:def|class|if|elif|else|for|while|try|except|finally|with|match|case|do)\b[^;]*:\s*$/;

/** Mot-clé qui introduit une exécution : jamais une simple signature. */
const STATEMENT_KEYWORD =
  /^(?:return|if|elif|else|for|foreach|while|switch|case|break|continue|throw|raise|yield|await|defer|del|delete|new|print|println|echo|assert|with|try|catch|finally|do|guard|panic|exit|emit|puts|require|typeof|instanceof|select|insert|update|merge|exec(?:ute)?|call|upsert|truncate)\b/i;

/** Marqueurs explicitement autorisés à tenir lieu de corps (contrat doc/05). */
const MARKERS =
  /À COMPLÉTER|A COMPLETER|TODO|FIXME|not implemented|unimplemented|NotImplemented(?:Error|Exception)|\bpass\b|(?:^|[^.\w])\.\.\.(?:[^.\w]|$)/i;

/** Commentaire de ligne (toutes familles). `;` isolé = terminaison structurelle. */
function isCommentLine(trimmed: string): boolean {
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("/*") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("<!--") ||
    trimmed.startsWith("-->") ||
    trimmed.startsWith("--") ||
    trimmed === ";"
  );
}

/**
 * Purge chaînes/commentaires de fin de ligne : un `"{"` littéral ne doit pas fausser la
 * profondeur de bloc (au pire une accolade fantôme → deny sur un fichier déjà suspect).
 */
function stripStringsAndComments(line: string): string {
  let out = "";
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (quote) {
      if (c === "\\") { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if (c === "/" && line[i + 1] === "/") break;
    if (c === "#") break;
    if (c === "-" && line[i + 1] === "-") break;
    out += c;
  }
  return out;
}

/** La ligne est-elle purement structurelle (`{`, `}`, `);`, `end`…) ? */
function isStructural(code: string): boolean {
  const t = code.trim();
  if (t === "") return true;
  if (/^[{}()[\];,<>]+$/.test(t)) return true;
  if (/^(?:end|begin|fi|esac|done)\b[\s\w]*;?$/i.test(t)) return true;
  return false;
}

/** Signature/declaration : une ligne qui n'écrit pas de logique. */
function isSignature(code: string): boolean {
  const t = code.trim().replace(/[;{]\s*$/, "").trim();
  if (t === "") return true;
  if (STATEMENT_KEYWORD.test(t)) return false;
  // imports, décorateurs, pragmas
  if (/^(?:import|from|export\s+(?:\*|\{)|require\s*\(|use|using|#include|#import|package|@[\w.]+)/.test(t)) return true;
  // declarations nommées (multi-langages)
  if (
    /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b/.test(t) ||
    /^(?:export\s+)?(?:abstract\s+)?(?:class|interface|type|enum|namespace|module|struct|trait|impl|protocol|record|actor|delegate)\b/.test(t) ||
    /^(?:async\s+)?def\s+\w+/.test(t) ||
    /^(?:pub(?:\([^)]*\))?\s+)?(?:fn|fun|func|sub|proc)\s+\w+/.test(t)
  ) return true;
  // `const f = (a) => {` / `const f = async () =>`
  if (/^(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*(?::[^=]+)?=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>/.test(t)) return true;
  // membre de données / annotation de type : `id: string;`, `total?: number`
  if (/^[\w$]+\??\s*:\s*[^=;(){},[\]]+[,;]?$/.test(t)) return true;
  // membre d'interface / signature typée : `login(e: string): void`
  if (/^[\w$<>[\],\s.?*&|:]+\s+[\w$]+\s*\([^()]*\)\s*(?::\s*[\w$<>[\],\s.|?]+)?$/.test(t)) return true;
  // méthode avec modificateurs : `public run(a: T): void`
  if (/^(?:public|private|protected|internal|static|readonly|abstract|override|async|final|virtual)\s+.+\([^()]*\)/.test(t)) return true;
  return false;
}

/**
 * `def f(): return 1` : le corps tient sur la ligne de signature — c'est un corps rempli,
 * pas une signature (seul `pass` / `...` / `raise NotImplementedError` le blanchit).
 */
const PY_INLINE_BODY =
  /^(?:async\s+)?def\s+[A-Za-z_]\w*\s*\([^)]*\)\s*(?:->[^:]+)?:\s*(\S.*)$/;

/** `BEGIN` … `END` d'une procédure stockée : ouvre / referme un corps SQL. */
const SQL_FRAME_OPEN = /^begin\b/i;
const SQL_FRAME_CLOSE = /^end\b/i;

function templateCarriesCode(inner: string): boolean {
  const hasStatement = inner.includes(";");
  const hasBlock = inner.includes("{") || /\b(?:function|return)\b/.test(inner);
  return hasStatement && hasBlock;
}

/**
 * Template portant du code (`;` + `{`/`function`/`return`) → accolades, donc analysé comme
 * un corps (sinon `eval(p)` sur un template-code passerait pour deux statements inertes) ;
 * template textuel → jeton inerte.
 */
function rewriteTemplates(text: string): string {
  return text.replace(/`([\s\S]*?)`/g, (_whole, inner: string) =>
    templateCarriesCode(inner) ? `{${inner}}` : "''",
  );
}

function isInertSegment(segment: string): boolean {
  const t = segment.trim();
  if (t === "") return true;
  if (MARKERS.test(t)) return true;
  return isStructural(t) || isSignature(t);
}

type ShapeToken = "statement" | "open" | "close";

/**
 * Profondeur des groupes `(`/`[` ouverts sur la ligne : une signature ou un appel étalé
 * sur plusieurs lignes reste structurel (ses continuations ne sont pas des statements).
 */
function groupDelta(code: string): number {
  let depth = 0;
  for (const char of code) {
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
  }
  return depth;
}
/**
 * Compte par unité de sens (`;`, `{`, `}`), pas par ligne : `function f(){a();b();c();d();}`
 * vaut 4 statements, pas 1. Fragment inerte ou groupe `(`/`[` ouvert en fin de ligne → non compté.
 */
function scanShapeTokens(code: string, trailingIsComplete: boolean): ShapeToken[] {
  const tokens: ShapeToken[] = [];
  let buffer = "";
  const flush = (): void => {
    if (!isInertSegment(buffer)) tokens.push("statement");
    buffer = "";
  };
  for (const char of code) {
    if (char === ";") flush();
    else if (char === "{") {
      flush();
      tokens.push("open");
    } else if (char === "}") {
      flush();
      tokens.push("close");
    } else buffer += char;
  }
  if (trailingIsComplete) flush();
  return tokens;
}

type LineKind = "blank" | "comment" | "marker" | "structural" | "signature" | "statement";

/** Classe une ligne AJOUTÉE : tout ce qui n'est pas explicitement inoffensif est un statement. */
function classifyAddedLine(code: string): LineKind {
  const t = code.trim();
  if (t === "") return "blank";
  if (isCommentLine(t)) return "comment";
  if (MARKERS.test(t)) return "marker";
  if (isStructural(t)) return "structural";
  if (isSignature(t)) return "signature";
  return "statement";
}

function hintLadder(kind: "body" | "file", detail: string): string {
  const lead =
    kind === "body"
      ? "Level 3+: function bodies are yours to write — I provide skeletons, signatures and hints (ask for the hint ladder L0–L4)."
      : "Level 3+: content this large is yours to write — I provide skeletons, config outlines and hints (ask for the hint ladder L0–L4).";
  return `${lead} ${detail}`;
}

/**
 * Le contenu ajouté a-t-il la forme d'un squelette (niveaux ≥ 3) ?
 * Deux régimes (doc/05) : markup/config → lignes ajoutées > SHAPE_MAX_FILE_LINES ; code →
 * budget de SHAPE_MAX_STATEMENTS statements par corps (un corps imbriqué compte dans le
 * corps englobant ; un texte sans corps ouvert est jugé sur ses statements isolés).
 * ok=false UNIQUEMENT sur détection explicite ; erreur interne → ok=true (fail-open :
 * le gate ne doit jamais bloquer la session par accident). Le `reason` (anglais, ≤ 2
 * phrases) cite le niveau et l'échelle d'aide L0–L4.
 */
export function shapeCheckAddedText(addedText: string, fileExtension: string): ShapeCheckResult {
  try {
    const text = typeof addedText === "string" ? addedText : "";
    const ext = normalizeExtension(fileExtension);

    if (MARKUP_EXTENSIONS.has(ext)) {
      const lines = text.split(/\r\n|\r|\n/);
      let counted = 0;
      for (const line of lines) if (line.trim() !== "") counted++;
      if (counted <= SHAPE_MAX_FILE_LINES) return { ok: true, suspiciousBlocks: 0 };
      return {
        ok: false,
        suspiciousBlocks: 1,
        reason: hintLadder(
          "file",
          `Detected ${counted} added lines in a ${ext || "plain"} file (limit ${SHAPE_MAX_FILE_LINES}).`,
        ),
      };
    }

    const lines = rewriteTemplates(text).split(/\r\n|\r|\n/);
    // Un budget par corps (accolade / bloc indenté `:` / SQL BEGIN) : un statement compte
    // dans TOUT frame ouvert, donc un bloc imbriqué monte le compteur du corps englobant.
    type FrameKind = "brace" | "py" | "sql";
    interface Frame {
      kind: FrameKind;
      statements: number;
    }
    const frames: Frame[] = [];
    let framesOpened = 0; // un texte qui n'ouvre aucun corps ne peut être qu'une insertion
    let braceDepth = 0;
    let groupDepth = 0; // `(` / `[` ouverts à la fin de la ligne précédente
    const pyBlocks: number[] = []; // indents des blocs indentés ouverts
    let inBlockComment = false;
    let worst = 0; // plus gros corps rencontré (pour le message)
    let blocks = 0; // corps fautifs (un corps n'est compté qu'une fois)
    let ambientStatements = 0; // statements hors de tout corps (insertion)
    let inlineBody = false; // `def f(): return …` — un corps rempli sur une ligne

    const pushFrame = (kind: FrameKind): void => {
      frames.push({ kind, statements: 0 });
      framesOpened++;
    };
    const popFrame = (kind: FrameKind): void => {
      const top = frames[frames.length - 1];
      if (top === undefined || top.kind !== kind) return; // structure mixte : on s'arrête là
      frames.pop();
    };
    const countStatement = (allowAmbient: boolean): void => {
      if (frames.length === 0) {
        // Une ligne de continuation (signature/appel multi-lignes) n'est pas un statement
        // isolé : elle ne nourrit pas la règle « sans corps ».
        if (allowAmbient) ambientStatements++;
        return;
      }
      for (const frame of frames) {
        frame.statements++;
        if (frame.statements > worst) worst = frame.statements;
        if (frame.statements === SHAPE_MAX_STATEMENTS + 1) blocks++;
      }
    };

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (inBlockComment) {
        if (trimmed.includes("*/") || trimmed.includes("-->")) inBlockComment = false;
        continue;
      }
      if (trimmed === "") continue;
      if (
        (trimmed.startsWith("/*") && !trimmed.includes("*/")) ||
        (trimmed.startsWith("<!--") && !trimmed.includes("-->"))
      ) {
        inBlockComment = true;
        continue;
      }

      const indent = rawLine.length - rawLine.trimStart().length;
      // Un décalage vers la gauche referme les blocs indentés qu'il dépasse.
      while (pyBlocks.length > 0 && indent <= (pyBlocks[pyBlocks.length - 1] as number)) {
        pyBlocks.pop();
        popFrame("py");
      }

      const code = stripStringsAndComments(trimmed);
      const continuing = groupDepth > 0; // la ligne commence dans un groupe `(` / `[`
      groupDepth = Math.max(0, groupDepth + groupDelta(code));
      const kind = classifyAddedLine(code);
      // Blind spot assumé : code caché dans un commentaire non compté — le dé-commenter
      // passe par `sed` (bloqué par index.ts à level ≥ 3) ; refuser les commentaires tuerait les squelettes doc/05.
      if (kind === "blank" || kind === "comment" || kind === "marker") continue;

      // `def f(): <corps>` : corps rempli sur la ligne de signature → refusé, sauf marqueur
      // (`pass`, `...`, `raise NotImplementedError`) qui reste un squelette.
      const inline = PY_INLINE_BODY.exec(code);
      if (inline !== null) {
        const body = (inline[1] ?? "").trim();
        if (body !== "" && !MARKERS.test(body)) inlineBody = true;
        continue;
      }

      // SQL stocké : `BEGIN` ouvre un corps, `END` le referme.
      if (SQL_FRAME_OPEN.test(code)) pushFrame("sql");
      else if (SQL_FRAME_CLOSE.test(code)) popFrame("sql");

      for (const token of scanShapeTokens(code, groupDepth === 0)) {
        if (token === "statement") countStatement(!continuing);
        else if (token === "open") {
          braceDepth++;
          pushFrame("brace");
        } else if (braceDepth > 0) {
          braceDepth--;
          popFrame("brace");
        }
      }

      if (PY_BLOCK_OPEN.test(code)) {
        pyBlocks.push(indent);
        pushFrame("py");
      }
    }

    if (inlineBody) {
      return {
        ok: false,
        suspiciousBlocks: 1,
        reason: hintLadder(
          "body",
          "Detected an inline body on the signature line (`def f(): …`): that body is filled, not a skeleton.",
        ),
      };
    }
    if (blocks > 0) {
      return {
        ok: false,
        suspiciousBlocks: blocks,
        reason: hintLadder(
          "body",
          `Detected ${worst} statements inside a single body (limit ${SHAPE_MAX_STATEMENTS}).`,
        ),
      };
    }
    // Aucun corps ouvert = insertion dans un corps existant (replace/edit) : au-delà du
    // budget de statements isolés, c'est un corps déguisé.
    if (framesOpened === 0 && ambientStatements > SHAPE_MAX_STATEMENTS) {
      return {
        ok: false,
        suspiciousBlocks: 1,
        reason: hintLadder(
          "body",
          `Added statements without a frame: ${ambientStatements} statements and no body opened (limit ${SHAPE_MAX_STATEMENTS}).`,
        ),
      };
    }
    return { ok: true, suspiciousBlocks: 0 };
  } catch {
    return { ok: true, suspiciousBlocks: 0 }; // fail-open : jamais de deny sur erreur interne
  }
}
