const MAX_EXPR_LENGTH = 200;

/**
 * Pure arithmetic tokenizer (numbers, +, -, *, /, ^, %, parentheses).
 * Never uses eval() or Function().
 */
function tokenize(raw) {
  const normalized = raw.replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '');

  if (!/^[0-9+\-*/%^().\s]+$/.test(normalized)) {
    throw new Error(
      'Expression contains unsupported characters. Only numbers and arithmetic operators (+, -, *, /, %, ^, parentheses) are permitted.'
    );
  }

  const tokens = [];
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < normalized.length && /[0-9.]/.test(normalized[i])) {
        if (normalized[i] === '.') dotCount += 1;
        if (dotCount > 1) throw new Error('Invalid decimal number in expression.');
        numStr += normalized[i];
        i += 1;
      }
      if (numStr === '.') throw new Error('Invalid standalone decimal point.');
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error('Numeric value out of range.');
      tokens.push({ type: 'number', value: val });
      continue;
    }

    if ('+-*/%^()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected token "${ch}"`);
  }

  return tokens;
}

/**
 * Recursive-descent arithmetic evaluator supporting precedence, parentheses,
 * unary +/-, exponentiation (^), and postfix percentage (N% => N / 100).
 */
export function evaluateMathExpression(expression) {
  if (typeof expression !== 'string' || !expression.trim()) {
    throw new Error('Mathematical expression is required.');
  }
  if (expression.length > MAX_EXPR_LENGTH) {
    throw new Error(`Expression exceeds maximum length of ${MAX_EXPR_LENGTH} characters.`);
  }

  const tokens = tokenize(expression.trim());
  if (tokens.length === 0) {
    throw new Error('Expression is empty.');
  }

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => {
    const t = tokens[pos];
    pos += 1;
    return t;
  };

  function parseExpression() {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parsePower();
      if (op === '/') {
        if (right === 0) throw new Error('Division by zero is not allowed.');
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parsePower() {
    let base = parseUnary();
    if (peek()?.type === 'op' && peek().value === '^') {
      consume();
      const exponent = parsePower();
      base = Math.pow(base, exponent);
    }
    return base;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let val = parsePrimary();
    while (peek()?.type === 'op' && peek().value === '%') {
      consume();
      val = val / 100;
    }
    return val;
  }

  function parsePrimary() {
    const token = peek();
    if (!token) throw new Error('Unexpected end of expression.');

    if (token.type === 'number') {
      consume();
      return token.value;
    }

    if (token.type === 'op' && token.value === '(') {
      consume();
      const val = parseExpression();
      const closing = peek();
      if (!closing || closing.type !== 'op' || closing.value !== ')') {
        throw new Error('Unbalanced parentheses in expression.');
      }
      consume();
      return val;
    }

    throw new Error(`Unexpected token "${token.value}" in expression.`);
  }

  const rawResult = parseExpression();
  if (pos < tokens.length) {
    throw new Error(`Unexpected trailing token "${tokens[pos].value}".`);
  }

  if (!Number.isFinite(rawResult)) {
    throw new Error('Calculation result is not a finite number.');
  }

  // Round minor IEEE-754 floating point noise (e.g. 0.1 + 0.2 -> 0.3)
  const rounded = Number(Number(rawResult).toPrecision(12));
  return rounded;
}

export const calculatorToolDefinition = {
  name: 'calculate_expression',
  description:
    'Safely evaluate a mathematical expression supporting +, -, *, /, parentheses, exponents (^), and percentages (e.g. "1250 * 18%").',
  parameters: {
    type: 'object',
    properties: {
      expression: {
        type: 'string',
        description:
          'Pure arithmetic expression to evaluate, e.g. "1250 * 18%" or "(450 + 150) / 3".',
      },
    },
    required: ['expression'],
    additionalProperties: false,
  },
  getStatusText: () => 'Calculating...',
  timeoutMs: 3000,
  async execute(args = {}) {
    try {
      const result = evaluateMathExpression(args.expression);
      return {
        success: true,
        expression: args.expression.trim(),
        result,
        formattedResult: String(result),
      };
    } catch (err) {
      return {
        success: false,
        expression: typeof args.expression === 'string' ? args.expression : '',
        error: err.message || 'Invalid mathematical expression.',
      };
    }
  },
};
