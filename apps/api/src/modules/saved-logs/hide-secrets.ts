const HIDDEN = '[hidden]'

// Every repeat has a limit, so a very long line can't make these slow.
const SECRET_NAME =
  '[\\w.-]{0,40}(?:passw(?:or)?d|passphrase|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential|authorization|cookie|session[_-]?id)[\\w.-]{0,40}'

const RULES: [RegExp, string][] = [
  // -----BEGIN PRIVATE KEY----- and the long lines of random letters below it
  [/-----(?:BEGIN|END) [A-Z ]{0,30}PRIVATE KEY-----.*/g, HIDDEN],
  [/^\s*[A-Za-z0-9+/]{60,}={0,2}\s*$/, HIDDEN],
  // https://user:password@host
  [/(:\/\/[^\s:/@]{0,100}:)[^\s/@]{1,200}@/g, `$1${HIDDEN}@`],
  // Cookies: everything after the name, because one line can hold many
  [/\b((?:set-)?cookie\s{0,5}[:=]\s{0,5})(?!["'\\]).+/gi, `$1${HIDDEN}`],
  // Bearer abc, Basic abc
  [/\b(Bearer|Basic) +[\w.~+/=-]{6,}/gi, `$1 ${HIDDEN}`],
  // "password": "abc def", with quotes around the value. The quotes may be escaped, as in JSON inside JSON.
  [
    new RegExp(`(${SECRET_NAME}\\\\?["']?\\s{0,5}[:=]\\s{0,5}\\\\?)(["'])(?:\\\\.|(?!\\2)[^\\\\])*(?:\\2|$)`, 'gi'),
    `$1$2${HIDDEN}$2`,
  ],
  // password=abc, token: abc
  [
    new RegExp(`(${SECRET_NAME}\\s{0,5}[:=]\\s{0,5})(?!["'\\\\]|\\[hidden\\]|(?:Bearer|Basic) \\[hidden\\])[^\\s,;&"']+`, 'gi'),
    `$1${HIDDEN}`,
  ],
  // JSON web tokens, AWS key IDs, and tokens of well-known services
  [/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g, HIDDEN],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, HIDDEN],
  [/\b(?:gh[pousr]_|github_pat_|glpat-|xox[abeprs]-|sk-|[sr]k_live_|AIza)[\w-]{16,}/g, HIDDEN],
  [/[\w.%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,5}/gi, '[email hidden]'],
]

/** Hides what looks like a password, token, key or email. It can't catch everything, and the website says so. */
export const hideSecrets = (line: string) =>
  RULES.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), line)
