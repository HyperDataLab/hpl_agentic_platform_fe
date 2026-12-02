import type { KnownSourceId, LiteratureSource, SourceField } from "@/lib/api/services/fetch-source-settings";

/** What this app says about a source. The Worker sends its own `key_url` and `help`; these fill in when it doesn't. */
export interface SourceInfo {
  name: string;
  /** What the engine uses the source for. */
  summary: string;
  fields: SourceField[];
  keyUrl: string;
  linkLabel: string;
  /** Where the key comes from, and which email goes with it. */
  help: string;
  keyLabel: string;
  keyDescription: string;
  emailLabel: string;
  emailDescription: string;
}

const GENERIC: Omit<SourceInfo, "name" | "fields" | "keyUrl" | "help"> = {
  summary: "",
  linkLabel: "Get an API key",
  keyLabel: "API key",
  keyDescription: "",
  emailLabel: "Email",
  emailDescription: "",
};

export const SOURCE_INFO: Record<KnownSourceId, SourceInfo> = {
  openalex: {
    ...GENERIC,
    name: "OpenAlex",
    summary:
      "The main literature search. Without a key the free daily quota runs out, and searches fail with HTTP 429.",
    fields: ["api_key", "email"],
    keyUrl: "https://openalex.org/settings/api",
    help: "Sign in to OpenAlex with this email; the key is on Settings › API. Enter that same email here so requests carry it (mailto).",
    keyDescription: "From openalex.org, Settings › API.",
    emailDescription: "The email you sign in to OpenAlex with. It goes with each request as mailto.",
  },
  semantic_scholar: {
    ...GENERIC,
    name: "Semantic Scholar",
    summary: "Paper details and citations. Without a key, the shared rate limit often turns searches away.",
    fields: ["api_key", "email"],
    keyUrl: "https://www.semanticscholar.org/product/api#api-key-form",
    linkLabel: "Request an API key",
    help: "Ask for a key with the request form; it is sent to the email you give there. Enter that email here too.",
    keyDescription: "The key Semantic Scholar sent you.",
    emailDescription: "Optional. The email you used in the request form.",
  },
  crossref: {
    ...GENERIC,
    name: "Crossref",
    summary: "DOI metadata and references. It needs no key.",
    fields: ["email", "api_key"],
    keyUrl: "https://www.crossref.org/documentation/retrieve-metadata/rest-api/tips-for-using-the-crossref-rest-api/",
    linkLabel: "Polite pool and tokens",
    help: "A contact email puts requests in Crossref's polite pool, which is faster and more reliable. A Metadata Plus token is optional.",
    keyLabel: "Metadata Plus token",
    keyDescription: "Optional. Only for a Metadata Plus subscription.",
    emailDescription: "A contact email Crossref can reach about the requests.",
  },
  arxiv: {
    ...GENERIC,
    name: "arXiv",
    summary: "Preprints.",
    fields: [],
    keyUrl: "",
    help: "No API key needed.",
  },
};

function isKnown(id: string): id is KnownSourceId {
  return Object.hasOwn(SOURCE_INFO, id);
}

/** The source as the page shows it: what the Worker sent, filled in from `SOURCE_INFO`. */
export function sourceInfo(source: LiteratureSource): SourceInfo {
  const known = isKnown(source.id) ? SOURCE_INFO[source.id] : null;
  return {
    ...GENERIC,
    ...known,
    name: source.name || known?.name || source.id,
    fields: source.fields,
    keyUrl: source.key_url || known?.keyUrl || "",
    help: source.help || known?.help || "",
  };
}
