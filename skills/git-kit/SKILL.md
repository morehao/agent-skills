---
name: git-kit
description: Git 工作流工具包。当用户要生成 commit message、提交/推送变更、按中文描述建/切分支、创建/更新 PR/MR、合并 PR/MR、打 tag 或发版（含创建 GitHub/GitLab Release）、切到最新 tag、瘦身 git 仓库为浅克隆、或拉取并分类 star 仓库时使用（如"写个commit信息""提交一下""开个分支做XX""提个PR""把PR合并掉""打个tag""发版""把仓库瘦身""分类我的star"等模糊表述）。
---

# Git Kit

Git 常见操作的统一入口。先按「意图路由」理解用户要做什么，落到一个分支执行，再按该分支的验收标准收尾（一个请求可命中多步，见「链路」）。

本 skill 采用多文件结构。**主文件只含意图路由。** 命中某个分支后，按「按需加载」指引读取对应子文件执行其完整流程，避免一次性加载全部内容。

## 意图路由（决策树）

从用户消息解析意图：单步请求落入唯一分支，多步请求按「链路」顺序执行。**不得跳过路由直接执行。**

| 分支 key | 命中信号（用户消息中出现） | 对应子文件 |
|---------|--------------------------|-----------|
| `commit-push` | 提交/推送当前变更（"提交""push""commit""推送"）；起点是稳定分支时自动建工作分支 | `references/commit-push.md`（含 `commit-format.md`） |
| `commit-message` | 只要 commit message 文案（"写个commit消息""生成commit信息"，或用户明确说"不用提交、只要文案"） | `references/commit-message.md`（含 `commit-format.md`） |
| `branch` | 分支 + 中文描述（"建个分支…""切到新分支…""开个分支做XX"） | `references/branch.md` |
| `pr-create` | 创建/更新 PR/MR（"提PR""创建合并请求""更新MR"） | `references/pr-create.md` |
| `pr-merge` | 合并 PR/MR 并回主干更新（"合并PR""合并MR""merge PR""把PR合掉""合入主干"）；命中后 head 为稳定分支时保留不删 | `references/pr-merge.md` |
| `tag` | 只给分支打版本标签并推送（"打tag""打个tag""打标签""release tag""给分支打标签"） | `references/tag.md` |
| `checkout-tag` | 切换到当前仓库的最新 tag（"切到最新tag""切换到最新标签""checkout最新tag""检出最新tag""切到最新版本"）；只切不改，默认 detached HEAD | `references/checkout-tag.md` |
| `release` | `pr-merge` 之后的发布段（"发版""发个版本""发布新版本""上线这个版本""走一遍release流程"）；从已合并的稳定分支打 tag → **默认创建 GitHub/GitLab Release** → 跟踪其他后效并逐项校验（不假定是 npm） | `references/release.md` |
| `slim` | 仓库瘦身/浅克隆/减小体积（"瘦身""清理git历史""shallow clone"） | `references/slim.md` |
| `star-classify` | 拉取并分类自己 star 的 GitHub 仓库（"分类我的star""把我star的仓库整理成清单"） | `references/star-classify.md` |

**模糊请求直接按意图覆盖交叉处理：**
- 既说"提交"又说"推送" → `commit-push`（含生成 message）；只说"信息/文案"或明确"不提交" → `commit-message`。
- PR/MR 相关：**"合并请求"作 GitLab 术语（名词）** → `pr-create`；**"合并"作动词**（合并XX/合入XX/merge）→ `pr-merge`。
- **`tag` 与 `release` 的分界**：`tag` 只给分支打标签就结束（任意分支、任意时机，不建平台 Release）；`release` 是 `pr-merge` **之后**的发布段——版本号已在稳定分支上，它负责打 tag、**默认创建 GitHub/GitLab Release**、跟踪其他后效（发布流水 / npm 等，按探测结果）并出回执。用户要「升版本/开 PR/合并」时不属于 `release`，走 `commit-push` + `pr-create` + `pr-merge`。
- 未命中任何信号 → 停止并询问用户具体要做的 Git 操作，不擅自动手。

### 链路（多步请求的唯一顺序）

请求里同时含多步时，只按下表往后走，不跳步、不并行：

| 链 | 顺序 |
|---|---|
| 主线 | `commit-push` → `pr-create` → `pr-merge` → `release` |
| 从分支起步 | `branch` →（改动完成后）`commit-push` → `pr-create` |
| 打 tag 前升版本 | `commit-push` → `pr-create` → `pr-merge` → 重新预检 → `tag` |

**边界——只走用户说过的那一步。** 请求里**明确包含**下一步意图才继续；只说了一步就停在该步，按该分支末节「下一步」提示可接什么。不得因为「链路还没走完」就替用户提 PR、合并、打 tag 或发版。

**参数约定**（从用户消息提取，优先于任何上下文）：
- `branch`：提取中文描述（候选分支名唯一依据）。
- `pr-create`：可选目标分支名；没有则探测目标仓库默认分支。
- `pr-merge`：优先取用户显式提供的编号/URL；没有则探测当前分支关联的开放 PR/MR；无论来源，合并前都展示「编号 + 标题 + 目标分支 + head 分支及其去向（将删除 / 稳定分支保留）」并给用户**三选项（是 / 否 / 自定义 id）**确认；探测不到则要求用户提供编号，不猜测。head 为稳定分支时**一律保留不删**，判定与覆盖规则见 `references/stable-branch.md` 与 `references/pr-merge.md`。
- `release`：至少给 `--version <v> [--version-file <路径>]` 或 `--tag <v1.1.0>`。**哪个文件是版本源由你读仓库判定**（脚本不认识任何清单格式；先验与每类现成命令见 `references/version-conventions.md`）：字面常量型用 `--version` + `--version-file`（边界匹配回查 + 回报行号），派生/注入型（Go ldflags、setuptools-scm、`${revision}`、Composer）只用 `--tag`；发布流水硬校验版本的仓库加 `--require-version-match`。`STATE=NEEDS_TARGET` 表示还没定目标版本（不是要用户报 tag），`STATE=BLOCKED` 按 `BLOCKERS` 处理（含多版本线 `target-tag-ambiguous`：必须显式给完整 tag）；不自行改版本号。
- `tag`：可选分支名或 tag 名（`$1`）；没有则探测最新 tag 与来源分支、候选分支、候选版本号并**先展示给用户选择确认**，不擅自决定打哪个分支/版本。目标是**发布**的仓库要额外对齐版本号（tag 版本必须等于版本源文件里的声明值，否则发布流水拒绝发布）——版本源文件由读仓库决定，不一致时先走 `commit-push` + `pr-create` 升版本，见 `references/tag.md`「发版约束」。
- `checkout-tag`：可选目标 tag 名；没有则探测最新 tag（按版本号，非 semver 退化为最近创建）。默认切到 detached HEAD，用户明确要基于该 tag 开发时才建分支。
- `slim`：可选保留天数 `N`；没有则默认 `30 days ago`。

**两类消息的上下文约束：**
- 命中 `commit-message` 或 `branch` 分支时，只处理用户提供的话术/描述，**忽略任何代码、文件、git diff、git status 等上下文**。
- 命中 `commit-push`、`pr-create`、`pr-merge`、`tag`、`release`、`checkout-tag`、`slim` 分支时，主动读取 git 状态是必要的（diff/remote/历史）。

## 按需加载

确认分支后，执行以下子文件的完整流程：

- `commit-push` 或 `commit-message`：先 `read references/commit-format.md`，再 `read references/<对应分支>.md`，最后按该文件执行。`commit-push` 另需先 `read references/stable-branch.md`（起点是稳定分支时自动建分支，发版升版本不例外）。
- `branch`：`read references/branch.md`。
- `pr-create`：先 `read references/repo-id.md`（gh/glab 的仓库参数规则），再 `read references/pr-create.md`。
- `pr-merge`：先 `read references/stable-branch.md`（判定 head 是否保留）与 `read references/repo-id.md`（gh/glab 的仓库参数规则），再 `read references/pr-merge.md`。
- `tag`：先 `read references/stable-branch.md`（候选分支的稳定分支偏好），再 `read references/tag.md`（含「发版约束」：版本号对齐与升版本顺序），用 `scripts/changelog.sh --link-to <tag>` 生成原文层后，再在其上写**中文摘要层**（普通用户可读），两层拼成注记正文（推送前让用户确认）。
- `release`：先 `read references/ask-options.md`（**决策点一律用选项式提问**，不打印现状等人用自然语言回答），再 `read references/version-conventions.md`（**先认出仓库属于哪类版本约定，照该类命令取证**），再 `read references/release.md`（发布段流程与计划卡），再 `read references/tag.md`「发版约束」（版本对齐与注记 tag），运行 `scripts/release-preflight.sh` 做只读预检（**版本源要自己读仓库声明**：`--version <v> --version-file <路径>` 或 `--tag <tag>`，脚本只回查「声明的文件里有没有这个版本」；返回 `STATE` 决定是打 tag、只验证、还是先定版本源；同时给出 `RELEASE_PLATFORM` / `RELEASE_CLI_READY` / `RELEASE_EXISTS` 决定 Release 是创建还是只校验，`EFFECT_HINTS` 给出发布步骤原文；`BLOCKERS` 非空即停，`WARN` 只如实报告），用 `scripts/changelog.sh --link-to <tag>` 生成**原文层**，再在其上写**中文摘要层**，两层拼成并**落盘冻结**变更说明（`BODY` 进 tag 注记与 Release body，推送前过目；之后不再重算，`TAGGED` 重跑从 tag 注记读回）；**Release 默认由流程创建**（`EFFECT_RELEASE=workflow` 时只校验，不重复建）。打 tag 与创建/校验 Release 后，用 `scripts/release-verify.sh --platform <p> --tag <tag> [--probe-url <产物 URL>]` 等流水 + 验 Release + 验产物（一次出 `KEY=VALUE` 回执；产物无公开地址就不传，以流水结论为准；npm 仓可用 `--npm-pkg <包名>` 别名；默认 3 分钟 / 5 秒，`VERIFY_REASONS` 给出失败/未知原因）。若用户选择把变更写进 `CHANGELOG.md`：`changelog.sh --from <上个 tag> --to <BASE_REF> --version <tag> --link-to <tag> --write CHANGELOG.md` → 开 `docs/changelog-<tag>` 分支 → `pr-create` → `pr-merge` → 重新预检，再打 tag（正文仍用先前冻结那份）。
- `checkout-tag`：`read references/checkout-tag.md`（探测最新 tag → 冲突预检不丢改动 → 切到 detached HEAD；只切不改，要开发才建分支）。
- `slim`：`read references/slim.md`，按其中指引运行 `scripts/git-slim.sh`（脚本为单一真源，与 `/git/slim` 命令共用）。
- `star-classify`：`read references/star-classify.md`，按其中指引运行 `scripts/git-star.sh`。

## 运行前提（跨平台）

脚本是 bash 写的：macOS / Linux 原生可跑；Windows 需要 **Git Bash**（随 Git for Windows 安装），用 `bash scripts/...` 调用。
不要用 PowerShell / cmd 直接跑，也不要用 WSL 的 bash 跑本仓脚本（`$ROOT` 与 `/tmp` 不在同一文件系统视图）。
`.gitattributes` 已声明 `*.sh text eol=lf`，clone 后脚本就是 LF，不需要 `dos2unix`。
