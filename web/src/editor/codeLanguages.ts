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

export function codeLabel(language: string): string {
  const key = (language || 'text').toLowerCase();
  if (CODE_LABELS[key]) return CODE_LABELS[key];
  const known = CODE_LANGS.find(([value]) => value === key);
  if (known) return known[1] + ' Code';
  return key ? key.charAt(0).toUpperCase() + key.slice(1) + ' Code' : 'Text Snippet';
}
