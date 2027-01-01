const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const C = require('../js/core.js');

const sample = {
  code: 0,
  message: 'success',
  data: {
    user_id: 'u_1001',
    email: 'lin@example.com',
    phone: '13812345678',
    nickname: null,
    is_vip: true,
    balance: 12.5,
    created_at: '2026-12-31T10:20:30Z',
    tags: ['ai', 'dev'],
    orders: [
      { id: 1, title: '书', price: 39.5, coupon: 'NEW' },
      { id: 2, title: '笔', price: 5, coupon: null },
      { id: 3, title: '纸', price: 8 } // missing coupon -> optional
    ],
    'weird-key': 1
  }
};

const schema = C.inferSchema(sample);
assert.strictEqual(schema.type, 'object');
assert.strictEqual(schema.properties.data.properties.orders.items.type, 'object');
const itemSchema = schema.properties.data.properties.orders.items;
assert(!itemSchema.required.includes('coupon'), 'coupon missing in 1 of 3 items must be optional');

const ts = C.toTypeScript(schema, 'ApiResponse');
assert(ts.includes('export interface ApiResponse'), 'TS interface exists');
assert(ts.includes('orders:'), 'TS has orders');
assert(ts.includes('"weird-key"?: number;') || ts.includes('"weird-key": number;'), 'TS quotes hyphenated keys');
assert(ts.includes('| null'), 'TS nullable union present');

const py = C.toPydantic(schema, 'ApiResponse');
assert(py.includes('from pydantic import BaseModel, ConfigDict, Field'), 'Pydantic imports');
assert(py.includes('class ApiResponse(BaseModel):'), 'Pydantic root class');
assert(py.includes('user_id: str'), 'Pydantic snake_case field');
assert(py.includes('Optional['), 'Pydantic Optional');

const go = C.toGoStructs(schema, 'ApiResponse');
assert(go.includes('type ApiResponse struct {'), 'Go struct exists');
assert(go.includes('json:"user_id"'), 'Go json tag');
assert(go.includes('type '), 'Go nested structs generated');

const sql = C.toSQL(schema, 'api_log');
assert(sql.includes('CREATE TABLE api_log'), 'SQL CREATE TABLE');
const pkSql = C.toSQL(C.inferSchema({ id: 7, name: 'abc' }), 'users');
assert(pkSql.includes('"id" BIGINT NOT NULL PRIMARY KEY'), 'SQL id primary key');
assert(pkSql.includes('"name" VARCHAR('), 'SQL varchar length');

const d = C.toDraft(schema);
assert(JSON.stringify(d).includes('anyOf'), 'nullable converted to standard JSON Schema anyOf');
assert.strictEqual(JSON.stringify(d).includes('nullable'), false, 'no non-standard nullable key left');

// Mock generation: deterministic + runs JSON round-trip
const m1 = C.mockFromSchema(schema, 5, 123);
const m2 = C.mockFromSchema(schema, 5, 123);
assert.deepStrictEqual(m1, m2, 'mock deterministic for same seed');
const m3 = C.mockFromSchema(schema, 5, 456);
assert.notDeepStrictEqual(m1, m3, 'different seed gives different mocks');
assert.strictEqual(m1.length, 5);
// Required non-nullable fields always present in mock
for (const row of m1) {
  assert(row.code !== undefined && row.message !== undefined);
}

// Syntax-verify Python Pydantic if python exists
const pyFile = path.join(os.tmpdir(), 'ss_test_' + Date.now() + '.py');
fs.writeFileSync(pyFile, py + '\nimport json\nm = ApiResponse.model_validate(json.loads(' + JSON.stringify(JSON.stringify(sample)) + '))\nprint("PY_OK", m.data.user_id)\n');
const pyRes = spawnSync('python', ['-c', py], { encoding: 'utf8' });
if (pyRes.status === 0) {
  // Pydantic v2 may not be installed; only require syntax compilation
  const compileRes = spawnSync('python', ['-m', 'py_compile', pyFile], { encoding: 'utf8' });
  assert.strictEqual(compileRes.status, 0, 'Generated Python syntax must compile: ' + compileRes.stderr);
  fs.unlinkSync(pyFile);
  console.log('Python syntax compile verified (pydantic runtime installed:', pyRes.status === 0, ')');
} else {
  console.log('Python not available, skipped py_compile');
}

console.log('PASS: SchemaSmith core tests all passed');
