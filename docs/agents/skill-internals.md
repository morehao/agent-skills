# 技能内部规则

每个技能的 `SKILL.md` 是意图路由，细节在各自的 `references/` 与 `scripts/`。这里只记 agent 改东西时容易踩的硬规则与结构，避免改错真源。技能定位与分工（给人看）见 [技能说明](../skills.md)。

## git-kit

Git 工作流（message / commit-push / branch / pr-create / pr-merge / tag / checkout-tag / release / slim / star）。**请求分叉点：多文件结构**。`SKILL.md` 只做「意图路由」+「按需加载」指引；真实逻辑在 `references/`（各分支 .md）与 `scripts/`（.sh 脚本）。

`release` 只做 **`pr-merge` 之后**的发布段（打 tag → **默认创建 GitHub/GitLab Release** → 跟踪其他后效并逐项校验），**不改版本号、不开无关 PR**。唯一例外：用户选择写 `CHANGELOG.md` 时由 `changelog.sh --write` 写入并走一次分支 + PR（必须在打 tag 前合入，否则 tag 指向的提交没有这条记录）。

版本源由**读仓库判定**：`references/version-conventions.md` 给出 11 类主流约定的先验与现成命令——字面常量型给 `--version` + `--version-file` 边界回查并回报行号；派生/注入型只给 `--tag`；CI 硬校验版本的仓库加 `--require-version-match`。脚本里**没有任何清单格式知识**，只做「tag 样式推断 / 版本比较 / 可选回查」三件通用事，原生支持无 `package.json` 的仓库。

平台能力（`gh`/`glab`、是否已登录）与后效（workflow / GitLab pipeline / `EFFECT_HINTS` 发布步骤 + 可选 `--probe-url` 产物探测）都按仓库**探测**；事实由只读脚本 `scripts/release-preflight.sh` 给出 `STATE=READY|TAGGED|NEEDS_TARGET|BLOCKED` 与 `RELEASE_PLATFORM|RELEASE_CLI_READY|RELEASE_EXISTS|EFFECT_RELEASE`。测试：`scripts/tests/release-preflight-test.sh` / `release-verify-test.sh`（临时仓 + 桩，不需要 node）。变更说明分两层：`scripts/changelog.sh` 从 Conventional Commits 汇总**原文层**（确定性、可审计），模型在其上写**中文摘要层**（面向普通用户）；两层拼成同一份正文，`tag` 与 `release` 共用，既作 annotated tag 注记正文也作 Release body（推送前必须确认，tag 不可改；`TAGGED` 重跑从注记读回、不重算）。

发版纪律单独成篇，见 [发版纪律](release-discipline.md)。

## handoff

**刻意只有单文件 `SKILL.md`（29 行）**：规则 4 条 + 取证命令 + 输出骨架 5 节，没有 `references/`。把当前会话压成一段可直接粘贴的续跑提示：**只打印、不落盘**；新会话粘贴后先核对分支/工作区/关键文件再继续。入口 opencode `/handoff` 与 dsh `/handoff`（`print` 分支）。**frontmatter 不设 `disable-model-invocation`**：模型在技能清单里可见，既能被用户斜杠调用，也能在用户说「交接一下」或判定需要跨会话接力时自行加载——触发条件写进 `description`，别只依赖手动入口。dsh 侧命令注入仍指向 `$DSH_HOME/skills/handoff/SKILL.md` 的 read 兜底（插件仓既有实现），不以此作为可见性前提。

## project-insight

面向工程师产出「架构解构 + 设计判断」，落进知识库仓库（`{分类}/{项目}/`，README + 关注面子文档）。**正文以叙述为主，代码引用是可选证据**：只给反直觉结论、具体数字、安全边界、用户指定核验这几类论断，整篇零引用合法；凡写出的 `文件:行号` 必须经 `verify-references.mjs` 重定位（首末行锚点），`--stats` 只报密度、不阻断。

`SKILL.md` = 路由 + 铁律（真源验证 / 图表校验 / 增量先读 / 不代提交 / 基线先行）。流程：**0 落点 → 0.5 基线 → 1 模式（全新 / 增量）→ 2 规模分流 → 3 探索 → 4 类型 → 5 定维度 → 6 写作 → 7 校验 → 8 索引**。

- **基线**：`select-baseline.mjs`（稳定 tag > 稳定分支 > 默认分支 > 兜底矩阵）程序化选定；写作/校验必须同一棵基线工作树，基线写进 README 概览 + `CHANGELOG.md`。
- **校验**：`verify-references.mjs`（含引用才跑，零引用自动通过；`--diff` 增量预检、`--stats` 密度自查）、`check-mermaid.mjs` 真解析、`scan-narrative.mjs` / `check-narrative-all.mjs`（叙述型文档）、`audit-svg-topology.mjs`（SVG 边拓扑，含无 class 产物的几何推断）、`render-svg-preview.mjs`（自绘 SVG 的目视兜底）。
- references：`kb-repo-rules.md`（落点与入库）、`version-baseline.md`（基线与陈旧裁决）、`flow-new.md` / `flow-incremental.md`、`large-repo-workflow.md`（大而深并行）、`dimension-triggers.md` + `project-types/*`（类型与关注面规格）、`analysis-guide.md`（Why>What / 权衡 / 四要素）、`writing-guide.md`（写作与图表）、`grounding-guide.md`（引用与真源校验）、`data-model-guide.md`、`figure-batch-workflow.md`、`narrative-design-template.md`、`quantification.md`、`errors-and-fixes.md`。
- 落盘后不做 `git add/commit`；与 `project-wiki` 的分工是**产出性质不同**：本 skill 产设计判断（为什么、代价、可迁移），后者产系统说明（是什么、怎么用）。

## project-wiki

面向**不读源码的广泛读者**产出项目 Wiki（Markdown：内嵌 Mermaid + 可选 `assets/*.svg`，不依赖渲染服务与外链解析）。与 `project-insight` 的分工是**产出性质不同**：那边产设计判断与可迁移模式，代码引用按需；这边产系统说明，表达手段按**读者成本**排序（散文 → 图 → 表 → 代码），出处**收进章末一行** `> 依据：`（**不写可点击链接**，用 code span），正文**禁止出现任何校验痕迹**（锚点指纹、`Sources:`）。

`SKILL.md` = 意图路由 + **七条铁律**，其中两条最容易违规：

- **代码预算**：非图表代码块每页 ≤3 块、单块 ≤15 行、单页 ≤40 行；超了要么删，要么在页内写一行 `<!-- code-budget: <理由> -->` 显式豁免。
- **快照唯一**（第 7 条）：全部校验只对自述的那一个基线成立，校验根与 `--expect-baseline` 必须一起交。

流程：**0 定基线 → 0.5 版本契约 → 1 落点判定 → 2 模式判定（已有 wiki → 更新模式）→ 3–7**。

references：`version-contract.md`（单基线契约与陈旧三选一裁决）、`landing.md`（落点两模式：独立 `<cwd>/<项目名>-wiki/` 与 KB `{kb_repo}/{分类}/{项目名}-wiki/`，与 project-insight 的 `{分类}/{项目}/` **平级兄弟目录**、零文件名冲突）、`update-flow.md`（版本事件驱动的更新流程）、`page-plan.md`（页面规划与产出形态）、`page-templates.md`（各类页面骨架与必答问题）、`writing-style.md`（读者画像与代码准入三问）、`diagrams.md`（**图选型**：默认 Mermaid，仅结构/分层、左右对比、回边状态机、节点 ≥12 四类升级 SVG；含 Mermaid 硬约束）、`grounding-light.md`（轻量真源 + **严重度与归级判据** + 正文合法声明清单）。

**真实性移到作者侧**：`scripts/check-docs.mjs` 是自研门禁，**三档严重度 `error`/`warn`/`note`，语义已冻结**——`--strict` 只提升 warn，**note 在任何模式下都不影响退出码**但必须默认打印；新增检查一律 note，唯一够格升 error 的是落点 `[DOC-DOCROOT-IN-SRC]`（理由写在 grounding-light）。覆盖代码预算、依据行路径存在与行号未越界、首页索引一致性、图表复杂度与参与者声明、版本契约与校验根一致性、落点与 KB 索引可达性。`[DOC-SRC-UNPARSED]`/`[DOC-SRC-UNCHECKED]` 是两条**反静默**机制——认不出的引用写法、以及「有引用却没传 `--source-repo`」都要报出来，不当作没有引用跳过。引用/代码块/frontmatter 的解析实现是 `scripts/lib/doc-parse.mjs`（单一真源，与预检脚本共用）。

`scripts/check-all.mjs` 是**唯一门禁入口**（编排自研门禁 + 复用 project-insight 引擎的 Mermaid 真解析 / SVG 边拓扑审计，因此**无需另行 npm install**），汇总里带 note 计数并提醒「结论是否真的在自述基线上校验过」。`scripts/plan-update.mjs` 是**更新预检，不是门禁**：`--from <旧ref> --to <新ref>` 出两张清单（受影响页 `[DOC-UPDATE-TOUCHED]`、未覆盖变更面 `[DOC-UPDATE-UNCOVERED]`，并给行号漂移的真实新行号）；`--emit/--against` 做结构指纹前后比对（`[DOC-UPDATE-SHRUNK]`/`[DOC-UPDATE-PAGE-DROPPED]`）；退出码只表达「清单有没有产出来」。`scripts/select-baseline.mjs` 是 project-insight 同名脚本的薄壳。回归测试 `scripts/tests/gates-regression.sh`（**45 条断言**，含「故意违规必须被拦住」以及「note 不阻断、`--strict` 下也不阻断」的夹具）。落盘后**不做 git add/commit**。

## tech-design

技术方案 / 技术设计文档生成（原 `tech-design-proposal`，曾用名 `design-doc`）。多文件：`SKILL.md` 只做意图路由（**范围轴 + 组织三轴**：先按四信号找出 1–3 个**挑战点**，由它决定这一版做什么、取证看什么；再把**档位 × 场景 × 专题**三轴用于组织——档位定篇幅与时间盒（30 分钟 / 半天到两天 / 一周以上）、场景（单选）定过程义务、专题（可多选）定技术领域加固点，且只加深挑战点与硬约束落在的那几节；**场景判定前先答「落点」第 0 问**——新系统 / 既有系统的新模块 / 既有系统的既有模块，决定取证对象与义务增量：宿主约束、对宿主的影响、必须谁签）+ 工作流（澄清 → 定档 → 定落点与场景 → **定挑战点** → 选专题 → **取证（只取挑战点用得上）→ 按叙事链推理** → 量化 → 配图与撰写 → 自检落盘）+ 交付前自检 + 落盘收尾（含文档状态块：状态/作者/评审人/拍板人；收尾原为 `output.md`，已合并进 SKILL.md，避免两份说法漂移）。

**两种模式**：编写（默认，走 13 步）与评审（既有文档只出 `VERDICT` + findings，不重写、不补章节）；判定规则在 `SKILL.md` 顶部，评审流程在 `references/review-gate.md`「评审模式」。

references：`templates.md`（**叙事链 10 问与顺序依赖** + 三档骨架与各节必答项，三档都含「挑战点与取舍」节）、`scenarios.md`（**落点义务增量 A/B/C** + 六类场景义务包：新建/增量改造/结构重构/替换与迁移/下线与废弃/专项优化——必答项 + 章节增删 + 验收与回滚形态）、`focus-areas.md`（专题加固点与迁移手法手段库）、`data-model.md`（**数据库设计落法**：正文三张表——实体清单/字段/索引与查询匹配 + 简版 ER 图 + **DDL 只在附录**且为唯一可执行真源）、`quantification.md`（量化与量级估算：收益口径、可用性预算、最脆弱假设）、`quality-bar.md`（图/代码/论证红线 + 反模式表 + 评审清单）。

职责边界：**过程义务归场景**（落点义务 + 迁移/兼容/回滚/等价性验证），**技术必答项归专题**，两者不重复表述。

六条硬要求：

- **挑战点优先**：一份方案只有 1–3 处真需要设计（约束冲突 / 数量级跨越 / 所有权不清 / 失败不可逆），先找出来再定范围与取证；其余标「标准做法」不展开，写不出挑战点说明这份文档不该写。
- **事实有据**：既有系统的现状/影响面/调用方/容量水位必须带 `路径:行号`、监控口径或工单号，取不到标 `[待核实]`。
- **量化义务**：性能/容量/可用性/成本/收益的论断必须给数字 + 口径 + 假设。
- **取舍对偶**：每个选型写代价、不该选的场景，并回指目标或约束。
- **宁轻勿重**：不适用的章节删掉，不留 N/A；完整档必备章节确不适用写 `章节豁免：<理由>`。
- **图是论证**：结构/边界/流转/关系必须有图；下限为轻量档（有结构类章节即须有图）0 张起、标准 ≥2、完整 ≥3，确不适用写 `图豁免：<理由>`。

**质量靠三道闸，不靠自评**：① 交付前自检（作者侧，清单唯一真源是 `references/quality-bar.md`「表一 · 交付门槛（逐条）」，`SKILL.md`「交付前自检」只引用不单列，评审 rubric 用同一张表，所以作者自检与评审同一把尺子）；② 文档门禁 `scripts/check-design-doc.mjs`（规则与严重度清单以 `--list-rules` 为唯一真源，含**挑战点缺失或超量**、**追溯表挑战点列与承接核对**、**按章节缺图与档位最小图集**、章节豁免、断链、内部指代、体量与未定记号收口；三档严重度 + `--tier` 与 `--upstream` 编号对账，退出码 0/1/2 与 `project-wiki/scripts/check-docs.mjs` 同契约）；③ 评审 gate `references/review-gate.md`（独立上下文：门禁 → 清单判定 → 并行 lens，各写 `<文档目录>/reviews/` 子目录只回 `VERDICT` + top3）。**门禁只做机械项，语义判断归 gate**——这条分工写死在三个文件里，别互相越界。门禁回归测试 `scripts/tests/check-design-doc-test.mjs`（含「故意违规必须被拦住」与「note 在 `--strict` 下也不阻断」），跑在 CI 的 `contract` job。行为侧另有人工 baseline `scripts/tests/behavior/baseline.md`（要跑模型，不进 CI），结果回写 `references/anti-rationalization.md`。

骨架与主流模板的对齐点（上下文与边界**前置**、完整档「读者与关切」、**散文优先**、体量红线、不该写方案的判断）以及**有意偏离**（ADR 内嵌成追溯表、不设 degree-of-constraint 章节、不设质量树、不设 prior art）都记在 `references/templates.md` 文末的维护备注里——改骨架时同步那一节，别让下一轮复核把设计选择当成漏洞。

澄清环节**先读后问 + ≤200 字回声**，再按「用途 → 规模 → 落点 → 硬约束 → 上游编号」最多问 5 个，提问前先过六类歧义扫描（功能/数据/交互/非功能/约束/术语）。未定项三记号必须区分：`[待核实]`（事实缺口，去取证）、`[待澄清]`（决策缺口，写默认倾向 + 拍板人）、`[假设]`（替用户定的默认值）。**标准档及以上必须给「决策与需求对照表」**（决策 ID / 决策 / 挑战点 / 承接需求 / 备选含不做 / 验证手段 / 状态 / 置信度），门禁的 `TD-TRACE` 拦缺列或缺行，`TD-TRACE-CHALLENGE` 拦「挑战点」列的三种断链：缺列、某行空/自由文本、有挑战点没决策承接（孤儿挑战点）。

配图 **Mermaid 与 SVG 均为一等公民**，按图的职责选（结构/映射/对比/回边状态机 → SVG，走 `diagram-design` 产出；时序/线性小图/ER → Mermaid；节点 ≥12 或含分层/泳道/边界即改用 SVG），同一张图不做双份。**先图后文**：动笔前先填视图清单（章节 → 图 → 工具 → 承载关切 → 导读/落着）；下限为轻量档有结构类章节即须有图、标准 ≥2、完整 ≥3，由门禁 `TD-NO-DIAGRAM`（按章节）与 `TD-DIAGRAM-MIN`（档位下限）卡住，确不适用写 `图豁免：<理由>`。`scripts/check-mermaid.mjs` / `audit-svg-topology.mjs` / `render-svg-preview.mjs` 均为 project-insight 引擎的薄壳（单一真源）；SVG 结构图新画或重排后必须核对边拓扑（「看着对、边连错」是这类图最常见的隐性错误）——审计对无 class 的 `diagram-design` 产物会自动改走几何推断（含文本的矩形=节点、带 marker 且贴节点的线=连线），输出标「推断模式」；**`[EDGE-UNPARSED]` 或非 0 退出码一律视为未通过**，不要再当成「空跑即通过」；成稿含图必须校验，`[MERMAID-ERROR]` 与审计非 0 不静默放过。

## tech-design-research

`tech-design` 的**编排增强**（不重写 tech-design，真源仍是它）。定位：调研驱动的技术设计文档，典型是练习经典系统设计题（短链/秒杀/IM/Feed…）并对照同类开源实现。

流程：**定课题/档位/输出落点 → 开工确认（选项式）→ 开源调研（前置）→ 带参照系写第一版 → 按终局做取舍 → 评审门禁闭环 → 命名收尾**。**开工确认用选项问、每项都给推荐、别替用户拍板**：基调（**默认终局**，决定 `domain_id` 等不可逆结构）、档位（**默认完整**）、评审深度、交付动作（只分析/直接改）、取舍拍板权；不回答按默认值并在报告点明。**调研是默认行为**（默认选主流代表），用户点名了某开源项目则额外追加调研。**本技能不做任何 git 操作、不做技能发布**。三段增强：

- **开源调研前置**（`references/oss-research.md`）：**在写第一版之前**做——先读 README 出「业界 vs 本方案」横向表定缺口，再 `git clone --depth 1` 到 `/tmp` 读源码取证（唯一键/主键真实定义、ID 生成、跳转状态与缓存头、统计同步异步与去重、GeoIP 位置、URL 校验）；横向表作为第一版输入，用完清理。每条借鉴回指「写进哪节/哪个决策/采纳与否」，不抄 AGPL/GPL 代码，不硬凑低星 Go 仓当标杆。台账落 `.dsh/docs/notes/`。
- **终局取舍**：不可逆结构决定（唯一键、分片键、状态机枚举、契约字段）即使当期用不上也按终局定死并写「不改的代价」（如唯一键带 `domain_id`）；业界成熟方案优先，拍脑袋的换成业界方案并注明出处。
- **输出落点与命名规则**（`references/delivery.md`）：落点**先探测环境（找 `.obsidian`）再给选项让用户选一次**——用户指定优先，否则 Obsidian 存在时把库内最贴合的具体路径列进选项（推荐排第一）、并留库内其它目录/自定义路径；命名**规则**是 `<主题>-<类型>.md`（连字符、类型词用「系统设计/技术方案」，不用「设计文档」，不无分隔符连写），改名同步 wikilink，批量改前备份。
- **闭环验收**（`references/review-loop.md`）：门禁 `--strict` 到 0 error/0 warn、Mermaid 与 SVG 校验通过、按选定深度执行独立评审并收成单一 `VERDICT`（仅机械门禁档跳过语义评审），改完**重跑门禁**。lens 定义以 tech-design 的 `review-gate.md` 为真源，本文只补「带开源调研」这一路的特别检查。

与相邻技能边界（**窄触发，避免与 tech-design 误触**）：本技能与 `tech-design` 功能重叠（是其超集），故入口收窄——**仅当用户明确表达「调研/参考开源/对标业界/符合主流」时才进本技能**，否则一律 `tech-design`；tech-design 的 description 里也加了反向指路。只解读单个项目源码 → `project-insight`；只要独立图表 → `diagram-design`。

## resume-griller

面试官侧：简历 → 面试手册（Markdown）。`SKILL.md` = 六条铁律 + 0→5 工作流；细节在 `references/`（`question-design.md` 选题来源与深度阶梯、`answer-and-scoring.md` 四级锚点与判定、`handbook-format.md` 骨架与门禁契约）。

硬规则：

- **无源不出题**：每题 `题源` 必须引用简历原文（`「…」`）并带位置，缺了是 error（`RI-EVIDENCE`）。想考而简历里没有的，写进「必须核实」，不伪造成项目题。
- **答案不编事实**：示范答案分两层——简历可证事实用「我们」，方案推演用「我会」；缺口写 `〔待补充：…〕`、前提写 `〔假设：…〕`（note，不阻断）。这是与外部同类工具的核心差异：**答案键可以有空缺，不可以有虚构**。
- **领域水位是第二把尺**：`references/domains.md` 给出领域判定（公司/业务/技术栈三信号）与六个领域的核心风险、必答机制、常见坑；`orchestration.md` 规定多 agent 只按领域拆、不按题拆（reviewer 只回「哪条断言不成立」）。
- **答案正确性靠流程不靠门禁**：`references/accuracy.md` 是唯一真源（三层校验 + 20 条高频错误对照 + 措辞纪律 + 复核清单）；工作流多一步「3.5 技术复核」，有子 agent 时交独立上下文只回「哪条断言不成立」。门禁不做语义判断，别往里加「这句话对不对」的规则。
- **题源核验独立**：`verify-sources.mjs --resume <清洗稿>` 只回答「这段引文在不在原文里」——归一化包含 + 编辑距离容差（水印噪声）+ 数字守卫（改数字直接判失败）；省略写法按段核验。它不管「位置标得对不对」，那需要简历结构，交给人读。
- **门禁只判结构**：`check-interview-doc.mjs` 判元数据与 `level` / 四个段落 / 题源引用 / ★ 档位 / 优先级 / 时长预算与时间表对账 / 覆盖表引用 / 未收口记号；解析前标记代码围栏，围栏内内容不参与结构判断。61 条断言。题目深度与答案质量归 `references/question-design.md` 末节自检，不进门禁。
- **严重度冻结**：error 只给「文档自相矛盾」（缺段、缺必填项、引用不存在的题号、超时、时间表与逐题时长打架、★ 与 `level` 不一致、未收口 TODO）；warn 给完整性缺口（缺考点 / 危险信号 / 四档不全 / 答案过短）；note 只提示占位符与缺追问。`--strict` 只提升 warn，note 永不阻断。
- **材料不落仓**：简历、手册、JD 原文写用户目录，不进本仓 git；技能自身不复制候选人的任何材料。

## diagram-design（外部，不 vendor）

图的生产者，来自上游 [`cathrynlavery/diagram-design`](https://github.com/cathrynlavery/diagram-design)，本仓不做任何改动、也不纳入 `skills/` 与安装脚本。内部结构（45 个 `type-*.md` + `primitives-core.md` + `style-guide.md` + 213 个示例 HTML）由上游维护，本仓只记三条验收口径：导出带 `--system-fonts`（否则 `[SVG-EXTERNAL]`）、产物无 `node/edge` 钩子（审计自动切几何推断，`[EDGE-UNPARSED]` 即未通过）、无 `:root`/`prefers-color-scheme`（深色看 HTML，不看预览图）。

## disk-cleanup

磁盘空间回收。**一条流程不分叉**：只读测量 → 分类报告 → **用户勾选最终清理项** → 只跑勾选项 → 前后对比复核。v2 是「入口 + 内核 + 数据」三层：`scripts/mac_cleanup.sh` 只做参数解析、按编码分派与报告；`scripts/lib/{timeout,core,plan,probe,safety,audit,report}.sh` 是内核；`scripts/lib/targets/{system,dev,projects,orphans,newcodes,extras,cache-signature}.sh` 是各编码的实现；`scripts/data/codes.tsv`（29 个编码，唯一事实源）与 `scripts/data/protect.tsv`（硬/软保护清单）是数据。**唯一删除内核**是 `lib/safety.sh` 的 `dc_funnel_rm`（单条）与 `dc_batch_flush`（批量；逐条过同一套闸后攒批一次 `rm`，避免几千个路径各起 3~4 个进程把 macOS 的 4000 进程上限顶满）：路径断言（绝对、非 `/`、非 `$HOME`、无控制字符、无 `..`）+ 保护清单拦截 + `lsof` 在用检测 + 超时 + 审计，其余任何地方出现 `rm`/`find -delete` 都会被 `scripts/check-disk-cleanup-safety.mjs` 判失败（`cleanup-opencode.sh` 也接同一漏斗）。启动即断言 `HOME` 是绝对路径且存在，否则 `exit 2`（防止 `$HOME` 为空时整批路径塌缩成系统目录）。编码（`caches` `logs` `tmp` `varfolders` `snapshots` `trash` `systemlogs` `xcode` `node` `go` `python` `rust` `jvm` `homebrew` `cocoapods` `xcode-ios` `jetbrains` `docker` `appcache` `updaters` `browserold` `groupcontainers` `agentversions` `halfdownloads` `installers` `projects` `dshtmp` `projectcache` `orphans`）是勾选单位；`orphans` 是**只报告**的例外：A 档=三根（Caches/Logs/Saved Application State）+ 反向 DNS 名 + 30 天无改动 + 过了归属证明（运行中进程 / 内嵌次级 bundle id / pkgutil receipts），B 档=其余根标 `confidence: low`；删除只认 `--orphans-delete` 点名的路径。报告一律双口径（目录总量 vs 本次可删量）；`--json`（schema 3）另给 `codes[]`、只报告段 `reports[]`（`kb=-1` = 读不到）、`protected[]`、`audit{run_id,log}` 与 `manifest`。**候选清单**是预览的一等产物：`--clean --dry-run` 时漏斗进入 plan 模式（`dc_plan_probe`，只做断言与保护判定、不删、不跑 lsof），把每条候选（`code/decision/kind/path/reason/size_kb/sudo`）写进 TSV，默认落 `<台账目录>/manifests/plan-<run_id>.tsv`、只读沙箱退到 `$TMPDIR`，也可 `--manifest <路径>` 指定；因此清单与真实执行同源，不会漂移。外部命令型编码（`brew cleanup`、`docker system prune`、`tmutil`、`simctl`、`pnpm store prune`）在清单里记 `kind=command`，不假装能枚举文件。每个动作 append 一行到 `~/Library/Logs/disk-cleanup/operations.log`（5MB 轮转；**失败/跳过的路径逐条记**，action=removed/failed/skipped-empty/plan），`--history [--limit N] [--json]` 回放——这是「删了什么」的唯一事实来源，没有回滚功能。`--dry-run` 必须与 `--clean` 同用（单独使用 exit 2）；退出码 0 正常 / 1 有 partial|failed / 2 用法或校验错误。`cleanup-opencode.sh` 是**本地数据库这一个对象**的处理方式（默认 `.backup` + `integrity_check` 后才动数据，事务内删旧会话 + 清孤儿 snapshot + `VACUUM`）。门禁：`scripts/check-disk-cleanup-codes.mjs`（编码表/参数/sudo/引用一致）、`scripts/check-disk-cleanup-safety.mjs`（删除出口、bash 3.2 语法、`bash -n`、变量+中文陷阱）、`scripts/tests/run.sh`（225 条纯 bash 断言，假 HOME）。**`SKILL.md` 只做流程与铁律**（先测后删、用户勾选、不代删用户数据、sudo/沙箱交终端、保护清单不许绕过、不虚构数字），细节在 `references/`（`cleanup.md` 入口 + `safety.md` 原因码 + `tools/*` + 系统级/项目层/残留各篇）。

**缓存覆盖的发现规则**：`varfolders` 与 `projectcache` 还认 **GOCACHE 指纹**（顶层 ≥16 个 `00`–`ff` 分片 + 浅层 `*-a` 元数据首行 `v1 `）与 GOMODCACHE 指纹（`cache/download/**/*.ziphash`），不再只靠 `go-build*` / `.gocache` 名字；`dc_project_scan_roots_list` 在 `--projects-roots` 下自动找 `.git` **文件**的父目录，把 linked worktree 作为独立扫描根并入三个项目类编码（候选按路径去重），深度改从 worktree 根算。

**与外部工具（Mole）的边界**：不接运行时依赖、不内联其代码与清单；删除永远只走自家漏斗。Mole 只在研发期当差分 oracle（对照它的 dry-run 候选路径找覆盖缺口）。已知短板两条：候选路径清单只给 5 条样例（`sample_paths`），预览阶段看不到全集；「在用」判定只有 `lsof` 一层，缺活用户缓存、SQLite 占用、编译模型缓存三类。取舍理由与改造顺序见[决策记录](decisions.md)。
