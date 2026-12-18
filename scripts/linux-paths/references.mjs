// Tokenize only enough JavaScript and CSS to find literal file references. Source is never run.
const identifier = /[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy
const number = /(?:\d[\w.]*|\.\d[\w.]*)/y
const jsxName = /[\p{ID_Start}_][\p{ID_Continue}_.:-]*/uy
const punctuator = /(?:\.\.\.|=>|\?\.|\+\+|--|\*\*|&&|\|\||\?\?|[!=]==?|[<>]=|.)/sy
const control = new Set(['if', 'while', 'for', 'with', 'switch', 'catch'])
const beforeExpression = new Set([
  'await', 'case', 'delete', 'do', 'else', 'in', 'instanceof', 'new', 'of', 'return', 'throw',
  'typeof', 'void', 'yield',
])

function jsEscape(source, at) {
  const char = source[at]
  const simple = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' }
  if (Object.hasOwn(simple, char)) return [simple[char], at + 1]
  if (char === '\r' && source[at + 1] === '\n') return ['', at + 2]
  if (/[\n\r\u2028\u2029]/u.test(char ?? '')) return ['', at + 1]
  const escape = /(?:x([\da-f]{2})|u(?:([\da-f]{4})|\{([\da-f]+)\})|([0-3][0-7]{0,2}|[4-7][0-7]?))/iy
  escape.lastIndex = at
  const match = escape.exec(source)
  if (match) {
    const code = match[4] ? Number.parseInt(match[4], 8) : Number.parseInt(match[1] ?? match[2] ?? match[3], 16)
    if (code <= 0x10ffff) return [String.fromCodePoint(code), escape.lastIndex]
  }
  return [char ?? '', at + 1]
}

function jsTokens(source, jsx) {
  const tokens = []
  let at = source.startsWith('#!') ? source.search(/[\n\r]/u) : 0
  if (at === -1) return tokens

  function emit(type, value, offset) {
    const token = { type, value, offset, end: at }
    tokens.push(token)
    return token
  }

  function matchAt(pattern) {
    pattern.lastIndex = at
    const match = pattern.exec(source)
    if (match) at = pattern.lastIndex
    return match?.[0]
  }

  function lineComment() {
    while (at < source.length && !/[\n\r\u2028\u2029]/u.test(source[at])) at++
  }

  function regexLiteral() {
    let inClass = false
    for (let pos = at + 1; pos < source.length; pos++) {
      const char = source[pos]
      if (/[\n\r\u2028\u2029]/u.test(char)) return false
      if (char === '\\') {
        if (/[\n\r\u2028\u2029]/u.test(source[pos + 1] ?? '')) return false
        pos++
      } else if (char === '[') inClass = true
      else if (char === ']') inClass = false
      else if (char === '/' && !inClass) {
        at = pos + 1
        matchAt(identifier)
        return true
      }
    }
    return false
  }

  function quoted(quote) {
    const start = at++
    let value = ''
    let interpolated = false
    while (at < source.length) {
      const char = source[at++]
      if (char === quote) {
        return emit(interpolated ? 'boundary' : quote === '`' ? 'template' : 'string', value, start)
      }
      if (char === '\\') {
        const [decoded, end] = jsEscape(source, at)
        value += decoded
        at = end
      } else if (quote === '`' && char === '$' && source[at] === '{') {
        emit('boundary', '', at++)
        scanCode(true)
        interpolated = true
      } else {
        value += char
      }
    }
    return emit('boundary', '', start)
  }

  function jsxElement() {
    at++
    matchAt(jsxName)
    while (at < source.length) {
      const char = source[at++]
      if (char === '"' || char === "'") {
        const end = source.indexOf(char, at)
        at = end === -1 ? source.length : end + 1
      } else if (char === '{') {
        emit('boundary', '', at - 1)
        scanCode(true)
        emit('boundary', '', at - 1)
      } else if (char === '/' && source[at] === '>') {
        at++
        return
      } else if (char === '>') {
        break
      }
    }
    while (at < source.length) {
      if (source.startsWith('</', at)) {
        const end = source.indexOf('>', at + 2)
        at = end === -1 ? source.length : end + 1
        return
      }
      if (source[at] === '<') jsxElement()
      else if (source[at++] === '{') {
        emit('boundary', '', at - 1)
        scanCode(true)
        emit('boundary', '', at - 1)
      }
    }
  }

  function scanCode(interpolation = false) {
    const parentheses = []
    const braces = []
    let expression = true
    let statement = !interpolation
    let previous
    let pendingFunction
    let pendingClass
    while (at < source.length) {
      const start = at
      const char = source[at]
      if (/\s/u.test(char)) at++
      else if (source.startsWith('//', at) || source.startsWith('<!--', at)) lineComment()
      else if (source.startsWith('/*', at)) {
        const end = source.indexOf('*/', at + 2)
        at = end === -1 ? source.length : end + 2
      } else if (char === '}' && interpolation && braces.length === 0) {
        at++
        return
      } else if (char === '"' || char === "'" || char === '`') {
        previous = quoted(char)
        expression = statement = false
      } else if (char === '/' && expression && regexLiteral()) {
        previous = emit('literal', '', start)
        expression = statement = false
      } else if (jsx && expression && char === '<' && /[>\p{ID_Start}_]/u.test(source[at + 1] ?? '')) {
        emit('boundary', '', start)
        jsxElement()
        previous = emit('literal', '', start)
        expression = statement = false
      } else {
        const word = matchAt(identifier)
        if (word) {
          const property = previous?.value === '.' || previous?.value === '?.'
          const startsDeclaration = ['async', 'class', 'function'].includes(word)
          const afterLineBreak = startsDeclaration && previous && (!expression || previous.value === 'return') &&
            /[\n\r\u2028\u2029]/u.test(source.slice(previous.end, start))
          const declaration = statement || afterLineBreak || ['export', 'default'].includes(previous?.value) || previous?.declaration
          if (word === 'function' && !property) pendingFunction = declaration ? 'block' : 'expression'
          if (word === 'class' && !property) pendingClass = { depth: parentheses.length, kind: declaration ? 'block' : 'expression' }
          previous = emit('word', word, start)
          previous.declaration = word === 'async' && declaration
          expression = !property && beforeExpression.has(word)
          statement = !property && ['do', 'else', 'finally', 'try'].includes(word)
          continue
        }
        if (matchAt(number)) {
          previous = emit('literal', '', start)
          expression = statement = false
          continue
        }
        const value = matchAt(punctuator)
        const prior = previous
        previous = emit('punct', value, start)
        if (value === '(') {
          const wasProperty = ['.', '?.'].includes(tokens.at(-3)?.value)
          const isControl = !wasProperty && (control.has(prior?.value) ||
            (prior?.value === 'await' && tokens.at(-3)?.value === 'for'))
          parentheses.push(pendingFunction ?? (isControl ? 'control' : 'normal'))
          pendingFunction = undefined
          expression = true
          statement = false
        } else if (value === ')') {
          previous.context = parentheses.pop()
          expression = statement = previous.context === 'control'
        } else if (value === '{') {
          const classBody = pendingClass?.depth === parentheses.length ? pendingClass : undefined
          const kind = classBody?.kind ?? (prior?.value === '=>' ? 'expression' : prior?.context) ??
            (statement ? 'block' : 'object')
          if (classBody) pendingClass = undefined
          braces.push(kind)
          expression = true
          statement = kind !== 'object'
        } else if (value === '}') {
          expression = statement = ['block', 'control'].includes(braces.pop())
        } else {
          expression = ![']', '.', '?.', '++', '--'].includes(value)
          statement = value === ';' || (value === ':' && ['block', 'control'].includes(braces.at(-1)))
        }
      }
    }
  }

  scanCode()
  return tokens
}

function staticSpecifier(tokens, start, isImport) {
  let at = start
  if (isImport && tokens[at]?.type === 'string') return tokens[at]
  if (isImport && tokens[at]?.type === 'word') {
    at++
    if (tokens[at]?.value === ',') at++
  }
  if (tokens[at]?.value === '{') {
    while (at < tokens.length && !(tokens[at].type === 'punct' && tokens[at].value === '}')) at++
    at++
  } else if (tokens[at]?.value === '*') {
    at++
    if (tokens[at]?.value === 'as' && tokens[at + 1]?.type === 'word') at += 2
  }
  if (tokens[at]?.value === 'from' && tokens[at + 1]?.type === 'string') return tokens[at + 1]
}

export function javascriptReferences(source, jsx) {
  const tokens = jsTokens(source, jsx)
  const value = (at) => tokens[at]?.value
  const literal = (at) => ['string', 'template'].includes(tokens[at]?.type)
  const references = []
  function add(kind, token) {
    if (token) references.push({ kind, specifier: token.value, offset: token.offset })
  }
  function firstArgument(open) {
    if (value(open) !== '(') return
    let at = open + 1
    while (tokens[at]?.type === 'punct' && value(at) === '(') at++
    if (!literal(at)) return
    const token = tokens[at]
    const end = at + (at - open)
    while (++at < end) {
      if (value(at) !== ')' || tokens[at].type !== 'punct') return
    }
    if (tokens[end]?.type === 'punct' && [',', ')'].includes(value(end))) return { token, end }
  }
  for (let at = 0; at < tokens.length; at++) {
    if (tokens[at].type !== 'word' || ['.', '?.', '#'].includes(value(at - 1))) continue
    const word = value(at)
    if (word === 'import' && value(at + 1) === '(') {
      add('dynamic-import', firstArgument(at + 1)?.token)
    } else if (word === 'import' || word === 'export') {
      add(word, staticSpecifier(tokens, at + 1, word === 'import'))
    } else if (word === 'require') {
      const resolve = ['.', '?.'].includes(value(at + 1)) && value(at + 2) === 'resolve'
      let open = at + (resolve ? 3 : 1)
      if (value(open) === '?.') open++
      add(resolve ? 'require.resolve' : 'require', firstArgument(open)?.token)
    } else if (word === 'new' && value(at + 1) === 'URL') {
      const argument = firstArgument(at + 2)
      if (argument && value(argument.end) === ',' && [',', ')'].includes(value(argument.end + 6)) &&
          ['import', '.', 'meta', '.', 'url'].every((part, index) => value(argument.end + index + 1) === part)) {
        add('url', argument.token)
      }
    }
  }
  return references
}

const cssEscape = /(?:([\da-f]{1,6})(?:\r\n|[\t\n\f\r ])?|\r\n|[\n\r\f]|(.))/iy

export function cssReferences(source) {
  const references = []
  let at = 0

  function space() {
    while (at < source.length) {
      if (/\s/u.test(source[at])) at++
      else if (source.startsWith('/*', at)) {
        const end = source.indexOf('*/', at + 2)
        at = end === -1 ? source.length : end + 2
      } else break
    }
  }

  function readUntil(done) {
    let value = ''
    while (at < source.length && !done(source[at])) {
      const char = source[at++]
      if (char !== '\\') {
        value += char
        continue
      }
      cssEscape.lastIndex = at
      const match = cssEscape.exec(source)
      if (!match) break
      at = cssEscape.lastIndex
      const code = Number.parseInt(match[1], 16)
      value += match[1] ? String.fromCodePoint(code > 0 && code <= 0x10ffff ? code : 0xfffd) : match[2] ?? ''
    }
    return value
  }

  function cssString() {
    const quote = source[at++]
    const value = readUntil((char) => char === quote)
    if (source[at++] === quote) return value
  }

  function word() {
    return readUntil((char) => !/[\w\u0080-\uffff\\-]/u.test(char)).toLowerCase()
  }

  function url(kind, offset) {
    if (source[at] !== '(') return
    at++
    space()
    const quoted = source[at] === '"' || source[at] === "'"
    const specifier = quoted ? cssString() : readUntil((char) => char === ')' || /\s/u.test(char))
    space()
    if (source[at] === ')') {
      at++
      if (specifier) references.push({ kind, offset, specifier, urlSyntax: true })
    }
  }

  while (at < source.length) {
    space()
    const offset = at
    const char = source[at]
    if (char === '@') {
      at++
      if (word() !== 'import') continue
      space()
      if (source[at] === '"' || source[at] === "'") {
        const specifier = cssString()
        if (specifier) references.push({ kind: 'css-import', offset, specifier })
      } else if (word() === 'url') url('css-import', offset)
    } else if (char === '"' || char === "'") cssString()
    else if (/[\w\u0080-\uffff\\-]/u.test(char ?? '')) {
      if (word() === 'url') url('css-url', offset)
    } else at++
  }
  return references
}
