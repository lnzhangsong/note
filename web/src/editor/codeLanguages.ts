export const CODE_LANGS: [string, string][] = [['text', 'Plain Text'], ['javascript', 'JavaScript'], ['typescript', 'TypeScript'], ['jsx', 'JSX'], ['tsx', 'TSX'], ['json', 'JSON'], ['bash', 'Bash'], ['python', 'Python'], ['css', 'CSS'], ['html', 'HTML'], ['markdown', 'Markdown'], ['sql', 'SQL'], ['go', 'Go'], ['rust', 'Rust'], ['yaml', 'YAML'], ['java', 'Java'], ['c', 'C'], ['cpp', 'C++'], ['php', 'PHP'], ['ruby', 'Ruby'], ['swift', 'Swift'], ['diff', 'Diff'], ['xml', 'XML'], ['toml', 'TOML']];

const CODE_LABELS: Record<string, string> = {
  text: 'Text Snippet', plaintext: 'Text Snippet', plain: 'Text Snippet',
  javascript: 'JavaScript Code', js: 'JavaScript Code', typescript: 'TypeScript Code', ts: 'TypeScript Code',
  jsx: 'JSX Code', tsx: 'TSX Code', json: 'JSON Code', bash: 'Bash Code', sh: 'Bash Code', shell: 'Bash Code',
  python: 'Python Code', py: 'Python Code', css: 'CSS Code', html: 'HTML Code', markdown: 'Markdown Code', md: 'Markdown Code',
  sql: 'SQL Code', go: 'Go Code', rust: 'Rust Code', yaml: 'YAML Code', yml: 'YAML Code', java: 'Java Code',
  c: 'C Code', cpp: 'C++ Code', php: 'PHP Code', ruby: 'Ruby Code', rb: 'Ruby Code', swift: 'Swift Code',
  diff: 'Diff Code', xml: 'XML Code', toml: 'TOML Code',
  math_formula: 'TeX Formula',
};

const CODE_ALIASES: Record<string, string> = {
  js: 'javascript', node: 'javascript', ts: 'typescript', py: 'python',
  sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash',
  yml: 'yaml', md: 'markdown', rb: 'ruby', rs: 'rust', golang: 'go', 'c++': 'cpp', htm: 'html',
  plaintext: 'text', plain: 'text', txt: 'text', latex: 'math_formula', tex: 'math_formula',
  jsonc: 'json',
};

export function normalizeCodeLanguage(value: string): string {
  const key = String(value || 'text').trim().toLowerCase();
  if (key === 'text' || key === 'math_formula' || CODE_LANGS.some(([v]) => v === key)) return key;
  return CODE_ALIASES[key] || key;
}

export function isSupportedCodeLanguage(value: string): boolean {
  const key = normalizeCodeLanguage(value);
  return key === 'text' || key === 'math_formula' || CODE_LANGS.some(([v]) => v === key);
}

/** Language key to pass to Shiki: supported aliases are canonicalized, unknown values fall back to plain text. */
export function supportedCodeLanguage(value: string): string {
  return isSupportedCodeLanguage(value) ? normalizeCodeLanguage(value) : 'text';
}

export function codeLabel(language: string): string {
  const raw = String(language || 'text').trim();
  if (!isSupportedCodeLanguage(raw)) return (raw || 'text') + '（未支持）';
  const key = normalizeCodeLanguage(raw);
  if (CODE_LABELS[key]) return CODE_LABELS[key];
  const known = CODE_LANGS.find(([value]) => value === key);
  if (known) return known[1] + ' Code';
  return key === 'text' ? 'Text Snippet' : key;
}
