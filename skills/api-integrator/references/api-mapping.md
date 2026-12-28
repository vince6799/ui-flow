# OpenAPI → DTO 映射规范（api-integrator）

## api-map.json

```json
{
  "schema_version": 1,
  "variant": "V2",
  "openapi_ref": "api/openapi.yaml",
  "endpoints": [
    {
      "op": "listItems",
      "method": "GET",
      "path": "/v1/items",
      "query": { "page": "number", "pageSize": "number" },
      "response_dto": "ItemPage",
      "ui_state": "success",
      "mock_source": "features/<f>/ui/V2/mock.ts#success",
      "shape_diff": [
        "items[].createdAt: number(epoch) → UI 期望 ISO 字符串；在 features/<f>/api/dto.ts 转换"
      ]
    },
    { "op": "createItem", "method": "POST", "path": "/v1/items", "response_dto": "Item", "ui_state": "success", "shape_diff": [] }
  ],
  "error_mapping": {
    "401": "error（提示重新登录）",
    "403": "error（提示无权限）",
    "5xx": "error（可重试）",
    "network": "error（可重试）",
    "204 / empty array": "empty"
  }
}
```

## 分层规则

```
features/<f>/api/client.ts     # 请求层：baseURL、鉴权、超时；唯一允许出现 fetch/axios 的地方
features/<f>/api/dto.ts        # DTO → UI 模型转换（shape_diff 在这里落地）
features/<f>/api/errors.ts     # 错误归一化 → 四态
features/<f>/api/index.ts      # 对组件导出的唯一入口
features/<f>/ui/V2/*.tsx       # 只 import '../api'（或 '@ui-flow/...' 约定入口），不直接请求
```

## 命名约定

- `op` 与 OpenAPI `operationId` 一致；没有 operationId 时用 `<method><PathPascal>`
- DTO 名称与后端一致；UI 模型加 `Ui` 后缀（`Item` → `ItemUi`）
- 转换函数命名 `to<Item>Ui(dto: Item): ItemUi`

## 校验

- 每个 `ui_state` 都要有端点或 `error_mapping` 覆盖四态
- `shape_diff` 非空时，`dto.ts` 中必须有对应转换（人工核对）
- `dom-lock.json` 中所有 testid 在接入后仍存在
