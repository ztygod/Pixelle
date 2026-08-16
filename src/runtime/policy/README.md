# Runtime Policy 权限系统

Runtime Policy 是所有工具执行前的统一安全边界。工具参数通过 Zod 校验后，`ToolRunner` 会先调用策略引擎；只有返回 `Allow`，工具的 `execute` 才会真正运行。

## 执行流程

```text
工具名与原始参数
  → 参数 Schema 校验
  → 标准化 RuntimeAction
  → Workspace Scope / 敏感路径检查
  → 参数级风险分类与规则匹配
  → Allow / Ask / Deny
  → 执行工具或返回结构化错误
```

权限逻辑必须放在本目录中，不应重新散落到具体工具。工具只负责业务执行，`ToolRunner` 负责保证策略无法被绕过。

## 核心模块

- `tool-policy-engine.ts`：统一入口，解析动作、聚合规则结果并消费审批凭证。
- `tool-policy-types.ts`：标准动作、策略请求、决策和审批类型。
- `workspace-scope.ts`：工作区真实路径解析、路径穿越和符号链接逃逸防护。
- `approval-store.ts`：调用指纹、短时审批凭证和一次性消费。
- `command-parser.ts`：识别管道、重定向、控制符和命令替换。
- `command-classifier.ts`：将 Shell 参数分类为 Git、依赖、网络、验证等动作。
- `rules/`：有序命令规则，采用危险规则优先和默认拒绝策略。

## 决策语义

- `Allow`：明确识别的低风险操作，或当前任务已经获得相应能力。例如读取项目代码、代码搜索、`git diff`。
- `Ask`：具有明显副作用但可由用户授权的操作。例如写文件、安装依赖、网络访问、`git push`。
- `Deny`：不应通过普通审批放行的操作。例如访问工作区外路径、`.ssh`、私钥、符号链接逃逸、`git reset --hard`、`curl | bash` 和未知工具。

多个动作出现在同一次调用时采用最严格结果：`Deny > Ask > Allow`。无法可靠识别的 Shell 命令必须默认拒绝。

## Workspace Scope

所有文件动作只能使用相对路径。策略会先取得工作区 `realpath`，再解析目标路径：

1. 已存在的文件直接使用 `realpath`，消除符号链接。
2. 新文件从最近存在的父目录开始解析，再拼接尚未创建的部分。
3. 解析结果必须仍位于工作区真实路径之内。
4. `.ssh`、`.gnupg`、`.aws`、私钥等敏感路径直接拒绝。

策略会把规范化后的参数交给工具执行，工具不应继续使用未经策略处理的原始路径。涉及高安全等级写入时，文件适配层还应在写入瞬间再次检查父目录，以进一步降低检查与执行之间的 TOCTOU 风险。

## 一次性审批

`Ask` 决策包含 `ApprovalRequest`。调用方可通过 `createApprovalGrant()` 创建短时凭证，并在重试同一工具调用时传入 `ToolRunOptions.approvalGrant`。

凭证绑定以下内容：

- 工具名；
- 规范化后的完整参数；
- 工作区真实路径；
- 有效期和唯一 ID。

凭证只能消费一次。参数、命令或工作区发生变化时，策略仍然返回 `Ask`。

## 添加新工具

新增内置工具时必须在 `ToolPolicyEngine.resolveActions()` 中把参数转换成一个或多个 `RuntimeAction`，并为动作定义明确规则。只有设置 `Tool.definition.trusted: true` 的宿主自有实现会作为可信扩展执行；未分类的第三方或远程工具默认要求审批。

测试至少覆盖：低风险放行、副作用审批、危险操作拒绝、参数变体、路径穿越、符号链接逃逸和审批凭证重放。
