# 方法从哪里来

这是 Lauren Tan（`@poteto`，中文社区称“土豆姐”）公开工作方法的非官方中文整理。下表是为提示词编辑所作的转述，不是她的逐字引语。复述、专业词汇重写和任务深化都能在她的 `pstack` 源文件中直接找到；应用到周报、写作和客户反馈，是本版的迁移，不是她亲自给过的案例。

| 方法 | 可以回到哪里核对 | 对改写的影响 |
|---|---|---|
| 把目标还给提问者核对 | [复述目标的原帖](https://x.com/poteto/status/2104744961904394699) · [`in-your-own-words` 原版](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/in-your-own-words/SKILL.md) | 对口述抓住要解决的问题，不要求用户先把话理顺。原话清楚时，不额外安排确认轮次。 |
| 反向采访，分清目标和流程 | [《Automate Anything with Grok Bot》原文](https://x.com/poteto/status/2123159537016533493) · [带引文的阅读页](https://poteto.fyi/en/articles/automate-anything-with-grok-bot/) | 目标不清就问哪种结果有用；交接经验就问人实际上如何判断。一次一个关键问题，比让人填一整套表有效。 |
| 用专业词换掉模糊形容词 | [词汇帖](https://x.com/poteto/status/2128224903812006072) · [`reframe` 原版](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/reframe/SKILL.md) | 原版适合系统学词；快捷改写只选能区分实际行为的词。不能区分时，用情境或反例，不硬贴术语。 |
| 把任务做深，不做大 | [`sharpen` 原版](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/sharpen/SKILL.md) | 看内行做法、一手材料、具体方法、独立证据。能靠实验判别的事不靠辩论；偏好不是实验能替用户决定的。 |
| 用样品打破空谈 | [带实物回来，而非只问要不要做](https://x.com/poteto/status/2121417335055831368) · [《pstack 指南》第二部](https://x.com/poteto/status/2097732320606507506) · [本人仓库里的原型示例](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/poteto-help/references/recipes.md) | 需要选择时，把“谈几个方向”改成“拿同一段材料做出能比较的小样”。提供可见差异，不替用户选审美。 |
| 用大胆目标找另一条路 | [大胆目标的四个原例](https://x.com/poteto/status/2126754224843473374) · [快速补丁的代价](https://x.com/poteto/status/2121646643124809848) | 当小修已无效，可以让下一个 AI 找结构不同的方案；把挑战写作探索目标，而非硬凑指标或扩大授权。 |
| 证据优先，检验外在行为 | [实证提示原帖](https://x.com/poteto/status/2127183911050690606) · [验证是入口](https://x.com/poteto/status/2109436202554372476) · [主办方发布的本人演讲](https://www.youtube.com/watch?v=O_zcc6Xl12g) | 不笼统地写“给证据”，而要指明哪种证据说明哪项要求成立。运行成功不等于产品行为正确，找到相关文章也不等于结论成立。 |
| 把原因当假设，把反复错误做成检查 | [挑战前提、测行为](https://x.com/poteto/status/2097380152703615396) · [从观察到的失败长出规则](https://x.com/poteto/status/2065261102888575028) · [纠正环境而非反复提醒](https://x.com/poteto/status/2106542593656111276) | 别把用户猜的原因烙进任务；如果旧错反复出现，以真实反例定义什么情况算不通过。 |

## 更广的资料底本

- [DeaglePC/poteto-distilled：模式 A 技法库](https://github.com/DeaglePC/poteto-distilled/blob/c8c88e2cb6ac60fd285bb1e10845589f84a3e302/skills/poteto-distilled/references/prompt-patterns.md)。这是社区整理，不是本人作品。维护者[披露的采集口径](https://github.com/DeaglePC/poteto-distilled/blob/c8c88e2cb6ac60fd285bb1e10845589f84a3e302/README.md)是 260 条 X 帖文及回复，其中也有用于分析写作风格的样本，不能当成 260 条独立提示词。
- [poteto.fyi 来源索引](https://poteto.fyi/en/sources/)与[带原文的提示词专题](https://poteto.fyi/en/prompts/)是另一个社区整理入口。该索引列有 39 个提示词与协作主题、8 篇长文、10 场访谈或演讲；这些材料与前一个项目有重合，不合并计数。遇到来源冲突，优先看本人公开文本、技能源码或完整访谈。
