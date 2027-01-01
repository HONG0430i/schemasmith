# SchemaSmith · JSON 模型与 Mock 工厂

**在线直接用 👉 https://hong0430i.github.io/schemasmith/**

粘贴接口返回的 JSON，浏览器本地立即生成 **TypeScript 类型定义、Python Pydantic v2 模型、Go 结构体、JSON Schema（Draft 2020-12）与 PostgreSQL 风格 SQL 建表语句**，并附带种子的**批量仿真 Mock 数据生成器**和**一键下载本地 Mock 服务器脚本**。零依赖、纯静态、数据绝不上传服务器，双击本地 `index.html` 也能离线运行。

## 亮点功能

- **多语言类型建模**：
  - **TypeScript**：自动合并数组中多个对象的字段（只在部分对象出现的字段标为可选 `?`），处理 `null` 联合类型，非合法标识符的键名自动加引号。
  - **Python Pydantic v2**：自动生成嵌套 `BaseModel` 类、`ConfigDict(populate_by_name=True)`、非 Python 合法键名的 `Field(alias=...)` 映射与 `Optional` 标注（生成的代码已通过 `py_compile` 编译验证）。
  - **Go Struct**：导出大驼峰结构体名、`json:"..."` tag、可选字段 `omitempty` 与可空指针类型。
  - **SQL 建表**：根据字段语义推断 `BIGINT` / `DOUBLE PRECISION` / `VARCHAR(n)` / `TIMESTAMP` / `DATE` / `JSONB`（嵌套对象与数组自动存为 JSONB，并附查询提示），检测到整数 `id` 字段自动生成主键约束。
- **🎲 Mock 数据工厂**：
  - 用确定性随机数（`mulberry32` 种子）按 Schema 批量生成 1～500 条仿真 JSON。
  - 能识别字段语义与格式：中文姓名、邮箱、手机号、日期、ISO 时间、UUID、URL/头像、城市等自动填充真实感数据，而非无意义乱码。
  - **🚀 下载本地 Mock 服务器脚本**：导出独立零依赖的 `mock-server.js`，本机有 Node 就能直接 `node mock-server.js`，在 `http://localhost:3000/api` 起一个自带 CORS 跨域头的真实接口供前端联调。
- **🔗 链接分享与 🌐 Schema 模板广场**：
  - 「复制分享链接」把模型名和 JSON 编码进 `#s=` 网址哈希，同事点开即还原工作台（纯前端，不经过服务器）。
  - 模板广场数据来自仓库 GitHub Issues（`schema` 标签），开发者可以把常用的接口结构（统一分页包装、Webhook 回调、IoT 协议等）投稿分享，别人一键载入就能生成代码。

## 操作说明

1. 左侧粘贴 JSON（或点「载入示例」/ 上传 `.json` 文件），右侧即实时生成代码。
2. 顶部切换输出语言标签，点「复制代码」或「下载文件」保存对应格式文件。
3. Mock 标签页可调整生成条数和随机种子；点「下载本地 Mock 服务器脚本」即可离线起接口。

## 本地测试

```bash
npm test
```

## 参与共建

- 欢迎去模板广场分享你常用的 JSON 结构（或直接在 Issues 发带 `schema` 标签的模板）。
- 仓库 Issues 中挂有 `good first issue` 任务（例如 YAML 输入支持、编辑器代码语法高亮等），欢迎提 PR。合作联系：`2946087251@qq.com`。

## License

MIT
