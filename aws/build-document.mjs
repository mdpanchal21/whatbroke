// Prints the SSM document for one log file, for trying it by hand:
//   node aws/build-document.mjs /var/log/whatbroke-demo/app.log
import { LOG_PATH_PATTERN, scriptLines, ssmDocument } from './document.mjs'

const path = process.argv[2] ?? ''
if (!new RegExp(LOG_PATH_PATTERN).test(path)) {
  console.error('Give a full log path using only letters, numbers, dots, dashes and underscores.')
  process.exit(1)
}
const lines = scriptLines.map((line) => line.replace('__LOG_PATH__', path))
console.log(JSON.stringify(ssmDocument(lines), null, 2))
