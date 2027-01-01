/* SchemaSmith core: JSON -> JSON Schema -> TS / Pydantic / Go / SQL + Mock generator (UMD) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SchemaCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function detectStringFormat(s) {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'email';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'date';
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) return 'date-time';
    if (/^https?:\/\/[^\s]+$/i.test(s)) return 'uri';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return 'uuid';
    if (/^1[3-9]\d{9}$/.test(s)) return 'phone';
    return undefined;
  }

  function mergeSchemas(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.type !== b.type) {
      if (a.type === 'null' && b) return { ...b, nullable: true };
      if (b.type === 'null' && a) return { ...a, nullable: true };
      // numeric int + number -> number
      if ((a.type === 'integer' && b.type === 'number') || (a.type === 'number' && b.type === 'integer')) {
        return { type: 'number', nullable: !!(a.nullable || b.nullable) };
      }
      // heterogeneous types -> union string fallback
      const out = { type: 'any', types: Array.from(new Set([...(a.types || [a.type]), ...(b.types || [b.type])])) };
      out.nullable = !!(a.nullable || b.nullable);
      return out;
    }
    const nullable = !!(a.nullable || b.nullable);
    if (a.type === 'object') {
      const properties = {};
      const keys = new Set([...Object.keys(a.properties || {}), ...Object.keys(b.properties || {})]);
      const requiredA = a._seen ? a._seen : new Set(a.required || []);
      for (const k of keys) {
        properties[k] = mergeSchemas((a.properties || {})[k], (b.properties || {})[k]);
      }
      // required if required in BOTH (and seen in both if tracked)
      const required = Object.keys(properties).filter((k) => (a.required || []).includes(k) && (b.required || []).includes(k));
      const out = { type: 'object', properties, required };
      if (nullable) out.nullable = true;
      return out;
    }
    if (a.type === 'array') {
      const out = { type: 'array', items: mergeSchemas(a.items, b.items) };
      if (nullable) out.nullable = true;
      return out;
    }
    if (a.type === 'string') {
      const out = { type: 'string' };
      const fmt = a.format && a.format === b.format ? a.format : undefined;
      if (fmt) out.format = fmt;
      const ml = Math.max(a.maxLength || 0, b.maxLength || 0);
      if (ml) out.maxLength = ml;
      if (nullable) out.nullable = true;
      return out;
    }
    const out = { type: a.type };
    if (nullable) out.nullable = true;
    return out;
  }

  function inferSchema(val) {
    if (val === null || val === undefined) return { type: 'null' };
    if (typeof val === 'boolean') return { type: 'boolean' };
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) return { type: 'number' };
      return { type: Number.isInteger(val) ? 'integer' : 'number' };
    }
    if (typeof val === 'string') {
      const s = { type: 'string' };
      const fmt = detectStringFormat(val);
      if (fmt) s.format = fmt;
      if (val.length) s.maxLength = val.length;
      return s;
    }
    if (Array.isArray(val)) {
      if (!val.length) return { type: 'array', items: {} };
      let itemSchema = null;
      // For object items, union of required keys (only keys present in ALL elements are required)
      for (const v of val) {
        const s = inferSchema(v);
        if (!itemSchema) itemSchema = s;
        else itemSchema = mergeSchemas(itemSchema, s);
      }
      return { type: 'array', items: itemSchema || {} };
    }
    if (typeof val === 'object') {
      const properties = {};
      for (const k of Object.keys(val)) properties[k] = inferSchema(val[k]);
      return { type: 'object', properties, required: Object.keys(val) };
    }
    return {};
  }

  function toDraft(schema) {
    // Convert internal nullable flag to standard JSON Schema (Draft 2020-12)
    if (!schema || typeof schema !== 'object') return {};
    if (schema.types) return {};
    const base = {};
    if (schema.type) base.type = schema.type;
    if (schema.type === 'object') {
      base.properties = {};
      for (const [k, v] of Object.entries(schema.properties || {})) base.properties[k] = toDraft(v);
      if (schema.required && schema.required.length) base.required = schema.required.slice();
    } else if (schema.type === 'array') {
      base.items = toDraft(schema.items || {});
    } else if (schema.type === 'string') {
      if (schema.format && schema.format !== 'phone') base.format = schema.format;
      if (schema.format === 'phone') base.pattern = '^1[3-9]\\d{9}$';
    }
    if (schema.nullable) {
      if (base.type) return { anyOf: [base, { type: 'null' }] };
      return { anyOf: [{ type: 'null' }] };
    }
    return base;
  }

  function pascalCase(s) {
    const parts = String(s || 'Root').replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
    let out = parts.map((p) => p[0].toUpperCase() + p.slice(1)).join('') || 'Root';
    if (/^\d/.test(out)) out = '_' + out;
    return out;
  }
  function snakeCase(s) {
    const t = String(s || 'field').replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
    if (!t) return 'field';
    return /^\d/.test(t) ? '_' + t : t;
  }
  function isValidIdent(s, reserved) {
    return /^[A-Za-z_$][\w$]*$/.test(s) && !(reserved && reserved.has(s));
  }

  const TS_RESERVED = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'as', 'implements', 'interface', 'let', 'package', 'private', 'protected', 'public', 'static', 'yield', 'any', 'boolean', 'constructor', 'declare', 'get', 'module', 'require', 'number', 'set', 'string', 'symbol', 'type', 'from', 'of']);
  const PY_RESERVED = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'self']);

  function toTypeScript(schema, rootName = 'Root') {
    const blocks = [];
    const used = new Set();
    function uniqueName(base) {
      let n = base, i = 2;
      while (used.has(n)) n = base + i++;
      used.add(n);
      return n;
    }
    function typeExpr(s) {
      if (!s || !s.type) return 'unknown';
      let expr;
      switch (s.type) {
        case 'object': {
          const name = uniqueName(pascalCase(s._hintName || 'Nested'));
          const lines = [];
          for (const [k, v] of Object.entries(s.properties || {})) {
            const req = (s.required || []).includes(k);
            const keyStr = isValidIdent(k, TS_RESERVED) ? k : JSON.stringify(k);
            lines.push(`  ${keyStr}${req ? '' : '?'}: ${typeExpr(v)};`);
          }
          blocks.push(`export interface ${name} {\n${lines.join('\n')}\n}`);
          expr = name;
          break;
        }
        case 'array': {
          const inner = typeExpr(s.items || {});
          expr = (s.items && s.items.type === 'object' || s.items && s.items.type === 'array' ? inner : (inner.includes(' | ') ? `(${inner})` : inner)) + '[]';
          break;
        }
        case 'integer':
        case 'number': expr = 'number'; break;
        case 'boolean': expr = 'boolean'; break;
        case 'string': expr = 'string'; break;
        case 'null': expr = 'null'; break;
        default: expr = 'unknown';
      }
      if (s.nullable && expr !== 'null') expr += ' | null';
      return expr;
    }
    const rootCopy = { ...schema, _hintName: rootName };
    if (rootCopy.type === 'object') {
      const name = uniqueName(pascalCase(rootName));
      const lines = [];
      for (const [k, v] of Object.entries(rootCopy.properties || {})) {
        const req = (rootCopy.required || []).includes(k);
        const keyStr = isValidIdent(k, TS_RESERVED) ? k : JSON.stringify(k);
        lines.push(`  ${keyStr}${req ? '' : '?'}: ${typeExpr(v)};`);
      }
      blocks.unshift(`export interface ${name} {\n${lines.join('\n')}\n}`);
      return blocks.join('\n\n') + '\n';
    }
    const expr = typeExpr(rootCopy);
    return `export type ${pascalCase(rootName)} = ${expr};\n`;
  }

  function toPydantic(schema, rootName = 'Root') {
    const blocks = [];
    const used = new Set();
    function uniqueName(base) {
      let n = base, i = 2;
      while (used.has(n)) n = base + i++;
      used.add(n);
      return n;
    }
    function fieldName(k) {
      let fn = snakeCase(k);
      if (PY_RESERVED.has(fn)) fn += '_';
      return fn;
    }
    function typeExpr(s) {
      if (!s || !s.type) return 'Any';
      let expr;
      switch (s.type) {
        case 'object': {
          const name = uniqueName(pascalCase(s._hintName || 'Item'));
          emitClass(name, s);
          expr = name;
          break;
        }
        case 'array': expr = `list[${typeExpr(s.items || {})}]`; break;
        case 'integer': expr = 'int'; break;
        case 'number': expr = 'float'; break;
        case 'boolean': expr = 'bool'; break;
        case 'string': expr = 'str'; break;
        default: expr = 'Any';
      }
      if (s.nullable) expr = `Optional[${expr}]`;
      return expr;
    }
    function emitClass(name, s) {
      const lines = [`class ${name}(BaseModel):`];
      lines.push(`    model_config = ConfigDict(populate_by_name=True)`);
      lines.push('');
      const props = Object.entries(s.properties || {});
      if (!props.length) { lines.push('    pass'); }
      for (const [k, v] of props) {
        const fn = fieldName(k);
        const isOpt = !(s.required || []).includes(k) || v.nullable;
        const t = typeExpr(v);
        const fullT = isOpt && !v.nullable ? `Optional[${t}]` : t;
        const needsAlias = fn !== k;
        const arg = (v.requiredInList !== false && !isOpt) ? '...' : 'None';
        if (needsAlias) lines.push(`    ${fn}: ${fullT} = Field(${arg}, alias=${JSON.stringify(k)})`);
        else if (!isOpt) lines.push(`    ${fn}: ${fullT}`);
        else lines.push(`    ${fn}: ${fullT} = None`);
      }
      blocks.push(lines.join('\n'));
    }
    if (schema.type === 'object') {
      emitClass(uniqueName(pascalCase(rootName)), schema);
      return `from __future__ import annotations\n\nfrom typing import Any, Optional\nfrom pydantic import BaseModel, ConfigDict, Field\n\n\n` + blocks.join('\n\n\n') + '\n';
    }
    return `from __future__ import annotations\nfrom typing import Any\n\nRootModel = ${typeExpr(schema)}\n`;
  }

  function toGoStructs(schema, rootName = 'Root') {
    const blocks = [];
    const used = new Set();
    function uniqueName(base) {
      let n = base, i = 2;
      while (used.has(n)) n = base + i++;
      used.add(n);
      return n;
    }
    function goType(s, isOpt) {
      if (!s || !s.type) return 'any';
      let t;
      switch (s.type) {
        case 'object': {
          const name = uniqueName(pascalCase(s._hintName || 'Nested'));
          emitStruct(name, s);
          t = name;
          break;
        }
        case 'array': t = '[]' + goType(s.items || {}, false); break;
        case 'integer': t = 'int64'; break;
        case 'number': t = 'float64'; break;
        case 'boolean': t = 'bool'; break;
        case 'string': t = 'string'; break;
        default: t = 'any';
      }
      if (s.nullable || (isOpt && s.type !== 'object')) t = '*' + t;
      return t;
    }
    function emitStruct(name, s) {
      const lines = [`type ${name} struct {`];
      for (const [k, v] of Object.entries(s.properties || {})) {
        const opt = !(s.required || []).includes(k);
        const tag = `json:"${k}"` + (opt ? ',omitempty' : '');
        let fieldNameStr = pascalCase(k);
        if (!/^[A-Z]/.test(fieldNameStr)) fieldNameStr = 'F' + fieldNameStr;
        const comment = v.format && v.format !== v.type ? ` // format: ${v.format}` : '';
        lines.push(`\t${fieldNameStr} ${goType(v, opt)} \`${tag}\`${comment}`);
      }
      lines.push('}');
      blocks.push(lines.join('\n'));
    }
    if (schema.type === 'object') {
      emitStruct(uniqueName(pascalCase(rootName)), schema);
      return `package model\n\n` + blocks.join('\n\n') + '\n';
    }
    return `package model\n\n// RootType 根类型\nconst _ = 0\n`;
  }

  function sqlType(s) {
    if (!s || !s.type) return 'TEXT';
    switch (s.type) {
      case 'integer': return 'BIGINT';
      case 'number': return 'DOUBLE PRECISION';
      case 'boolean': return 'BOOLEAN';
      case 'string':
        if (s.format === 'date-time') return 'TIMESTAMP';
        if (s.format === 'date') return 'DATE';
        if (s.format === 'phone') return 'VARCHAR(20)';
        if (s.format === 'email') return 'VARCHAR(190)';
        if ((s.maxLength || 0) > 255) return 'TEXT';
        return `VARCHAR(${Math.min(255, Math.max(64, Math.ceil((s.maxLength || 32) * 1.5)))})`;
      default: return 'JSONB';
    }
  }

  function toSQL(schema, tableName = 'my_table') {
    const t = snakeCase(tableName);
    if (schema.type !== 'object') return `-- 根节点不是对象，无法直接生成表结构。请提供对象型 JSON。\n`;
    const lines = [`-- 由 SchemaSmith 生成（PostgreSQL 风格方言，MySQL 可将 JSONB 改为 JSON）`, `CREATE TABLE ${t} (`];
    const cols = [];
    const hasId = Object.keys(schema.properties || {}).includes('id');
    for (const [k, v] of Object.entries(schema.properties || {})) {
      const req = (schema.required || []).includes(k) && !v.nullable;
      const colName = '"' + k.replace(/"/g, '""') + '"';
      let line = `  ${colName} ${sqlType(v)}${req ? ' NOT NULL' : ' DEFAULT NULL'}`;
      if (k === 'id' && v.type === 'integer') line += ' PRIMARY KEY';
      cols.push(line);
    }
    lines.push(cols.join(',\n'));
    lines.push(');');
    const objCols = Object.entries(schema.properties || {}).filter(([, v]) => v.type === 'object' || v.type === 'array');
    if (objCols.length) lines.push(`\n-- 说明：${objCols.map(([k]) => '"' + k + '"').join('、')} 为嵌套对象或数组，已映射为 JSONB，查询时可用 ->> 运算符取值。`);
    if (!hasId) lines.push('-- 提示：未检测到 id 字段，如需自增主键可自行添加 "id" BIGSERIAL PRIMARY KEY。');
    return lines.join('\n') + '\n';
  }

  // ---------------- Mock data ----------------
  const SURNAMES = ['林', '陈', '周', '苏', '沈', '顾', '陆', '江', '许', '叶', '程', '谢'];
  const GIVEN = ['知行', '清晏', '星河', '明远', '亦辰', '子墨', '南絮', '望舒', '景行', '听澜'];
  const CITIES = ['南京', '杭州', '成都', '上海', '北京', '深圳', '武汉', '西安', '苏州', '青岛'];
  const DOMAINS = ['example.com', 'dev.local', 'mail.org', 'demo.cn', 'studio.net'];
  const WORDS = ['alpha', 'delta', 'luna', 'nova', 'orbit', 'pixel', 'quantum', 'raven', 'sigma', 'vector'];

  function mockString(s, key, rand, idx) {
    if (s.format === 'email') return `user${1000 + idx}${Math.floor(rand() * 90)}@${DOMAINS[Math.floor(rand() * DOMAINS.length)]}`;
    if (s.format === 'date') {
      const d = new Date(Date.UTC(2025, Math.floor(rand() * 12), 1 + Math.floor(rand() * 28)));
      return d.toISOString().slice(0, 10);
    }
    if (s.format === 'date-time') {
      const d = new Date(Date.UTC(2025 + Math.floor(rand() * 2), Math.floor(rand() * 12), 1 + Math.floor(rand() * 28), Math.floor(rand() * 24), Math.floor(rand() * 60), Math.floor(rand() * 60)));
      return d.toISOString();
    }
    if (s.format === 'uri') return `https://api.${WORDS[Math.floor(rand() * WORDS.length)]}.dev/v1/items/${1000 + idx}`;
    if (s.format === 'uuid') {
      const hex = '0123456789abcdef';
      let u = '';
      for (let i = 0; i < 36; i++) u += (i === 8 || i === 13 || i === 18 || i === 23) ? '-' : hex[Math.floor(rand() * 16)];
      return u;
    }
    if (s.format === 'phone') return '13' + Math.floor(rand() * 10) + String(10000000 + Math.floor(rand() * 89999999));
    const k = (key || '').toLowerCase();
    if (/name/.test(k) && !/user_?name|nickname/.test(k)) return SURNAMES[Math.floor(rand() * SURNAMES.length)] + GIVEN[Math.floor(rand() * GIVEN.length)];
    if (/user|account|login/.test(k)) return 'dev_' + WORDS[Math.floor(rand() * WORDS.length)] + '_' + idx;
    if (/city/.test(k)) return CITIES[Math.floor(rand() * CITIES.length)];
    if (/status|state/.test(k)) return ['active', 'pending', 'closed'][Math.floor(rand() * 3)];
    if (/title/.test(k)) return '示例标题 #' + (idx + 1);
    if (/desc|bio|content|text/.test(k)) return '这是一条由 SchemaSmith 生成的仿真文本，序号 ' + (idx + 1) + '。';
    if (/url|avatar|icon|image|photo/.test(k)) return `https://picsum.photos/seed/${idx}${Math.floor(rand() * 999)}/200/200`;
    return `${WORDS[Math.floor(rand() * WORDS.length)]}_${idx + 1}`;
  }

  function mockValue(s, key, rand, depth) {
    if (depth > 8) return null;
    if (s.enum && s.enum.length) return s.enum[Math.floor(rand() * s.enum.length)];
    if (!s || !s.type) return null;
    switch (s.type) {
      case 'boolean': return rand() > 0.3;
      case 'integer': {
        if (/price|amount|score|count|age|num/.test((key || '').toLowerCase())) return 1 + Math.floor(rand() * 999);
        return Math.floor(rand() * 100000);
      }
      case 'number': return Math.round((1 + rand() * 999) * 100) / 100;
      case 'string': return mockString(s, key, rand, depth);
      case 'array': {
        const n = 1 + Math.floor(rand() * 3);
        const arr = [];
        for (let i = 0; i < n; i++) arr.push(mockValue(s.items || {}, key, rand, depth + 1));
        return arr;
      }
      case 'object': {
        const obj = {};
        for (const [k, v] of Object.entries(s.properties || {})) {
          // Optional fields appear ~75% of the time so consumers see real optional behavior
          const isReq = (s.required || []).includes(k);
          if (isReq || rand() < 0.75) obj[k] = mockValue(v, k, rand, depth + 1);
          else obj[k] = null;
        }
        return obj;
      }
      default: return null;
    }
  }

  function mockFromSchema(schema, count = 3, seed = 42) {
    const rand = mulberry32(seed);
    const out = [];
    for (let i = 0; i < count; i++) out.push(mockValue(schema, 'item', rand, 0));
    return out;
  }

  return { inferSchema, toDraft, mergeSchemas, toTypeScript, toPydantic, toGoStructs, toSQL, mockFromSchema, snakeCase, pascalCase };
});
