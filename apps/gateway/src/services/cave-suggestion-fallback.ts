import type { ChatRequest } from "@cave/contracts/v2";

type Conversation = Exclude<ChatRequest, { kind: "greeting" }>;

// Match concepts, never splice untrusted names, messages, or model text into a chip.
// More specific situations precede broad themes such as communication and feelings.
type Topic = readonly [match: RegExp, subject: string, explore: string, next: string];
const speech = /上台|台上|发言|演讲|答辩|汇报|当众讲话|公开讲话|演说/u;
const space = /独处|个人空间|自己的空间|独立空间|一个人(?:待|静|呆)|单独待/u;
const reaction = /受伤|伤心|难过|失落|失望|委屈|生气|被冷落|情绪激动|心里难受/u;
const topics: Topic[] = [
  [/分开睡|分房睡|分床/u, "分开睡", "怎样解释想分开睡的原因，避免被误会？", "怎么商量一个双方都能接受的试睡安排？"],
  [/强迫症|强迫(?:行为|思维)|反复(?:确认|检查)/u, "反复确认", "怎样分辨普通的谨慎和反复确认的冲动？", "咨询专业人士时，怎么描述反复检查的情况？"],
  [/被夸|夸我|称赞|表扬|赞美|夸奖/u, "接受赞美", "为什么听到夸奖反而会不自在？", "能陪我练习一句自然接受赞美的回应吗？"],
  [/同龄人|攀比|比不上|不如别人|(?:拿|跟|和).{1,10}(?:比较|对比|比[，。])/u, "和别人比较", "怎么觉察自己什么时候开始和别人比较？", "怎么找到适合自己的衡量标准？"],
  [speech, "当众发言", "怎样让发言的开头更自然？", "如果上台时突然卡住，怎么接着讲？"],
  [/隐私|密码|翻看|查手机|定位|聊天记录/u, "隐私", "关心和侵犯隐私的界线在哪里？", "怎么说清楚哪些信息不想分享？"],
  [/避孕|怀孕|经期|月经|生理期|痛经|例假|月经周期/u, "生理健康", "哪些身体变化值得特别留意？", "咨询医生前可以准备哪些问题？"],
  [/身体不适|身体反应|疼痛|痛感|不舒服|头痛|肚子疼|胸闷|就医|看医生/u, "身体感受", "怎样观察身体发出的信号？", "什么情况下需要及时就医？"],
  [/睡前|睡眠|睡觉|入睡|失眠|睡不着|作息|熬夜|早醒/u, "睡眠", "怎么分辨影响睡眠的因素？", "今晚睡前可以先试哪个小调整？"],
  [/拒绝|说不(?=$|[，。！？]|伤人)|说[“「]不[”」]|不同意|不愿意|勉强答应/u, "拒绝", "怎样分辨自愿和勉强答应？", "能帮我练习一句明确的拒绝吗？"],
  [/性同意|亲密接触|身体接触|触碰|拥抱|牵手|亲吻|性行为|性生活/u, "身体界限", "怎样确认彼此都愿意？", "如果中途改变主意，可以怎么说？"],
  [/过夜|留宿|住宿|同住|分房|同床/u, "过夜安排", "过夜前有哪些期待值得先谈清楚？", "临时想换个安排时可以怎么说？"],
  [/回家|返程|提前离开|离开时间/u, "回家安排", "怎样提前商量好回家的时间？", "想早点离开时，怎样开口更自然？"],
  [/独处|安静|个人空间|自己的空间|独立空间/u, "独处空间", "怎样判断自己需要多少独处时间？", "怎么表达想安静一会儿，又不让人误会？"],
  [/消息|已读|秒回|不回|失联|联系频率|异地/u, "联系频率", "怎么找到彼此都舒服的联系频率？", "能给我一句商量回消息时间的说法吗？"],
  [/争吵|争执|吵架|冲突|冷战|闹矛盾|分歧/u, "分歧", "怎样分清争论的表面和真正的分歧？", "争执过后，怎么重新开始对话？"],
  [/分手|失恋|分开(?:了|后|一段时间)|离婚|复合|前任/u, "关系变化", "怎样分辨留恋和想继续这段关系的区别？", "关系变化时，怎么照顾自己的感受？"],
  [/信任|嫉妒|吃醋|猜疑|不安全感|安全感/u, "安全感", "怎么辨别哪些担心有事实依据？", "怎样表达对安全感的需要？"],
  [/边界|界限|底线|越界|分寸/u, "边界", "怎么判断自己的边界在哪里？", "能帮我把这条界限说得更清楚吗？"],
  [/社交|聚会|人多|陌生人|当众|尴尬|融入/u, "社交", "怎样找到自己舒服的社交节奏？", "在人多的场合，怎么给自己留点空间？"],
  [/搬家|换城市|新环境|适应|转学/u, "适应变化", "怎么分清是暂时不习惯，还是不适合？", "在变化中，怎样给自己多一点安定感？"],
  [/照顾家人|照护|带孩子|育儿|家务|分工/u, "分工", "怎样看见那些容易被忽略的付出？", "怎么提出更公平的分工？"],
  [/花钱|开销|消费|借钱|存款|经济压力/u, "金钱压力", "怎么分清实际开销和心理负担？", "怎么表达自己在花钱上的顾虑？"],
  [/拖延|完美主义|完美|效率|专注/u, "行动压力", "怎样找出最难开始的那一步？", "怎么把目标拆得更容易开始？"],
  [/职场|上司|工作|同事|领导|加班|离职|面试/u, "工作", "怎么分清工作要求和额外的压力？", "怎样在工作中表达合理的需要？"],
  [/学校|考试|备考|学习|成绩|学业/u, "学习压力", "怎样分辨压力来自任务还是期待？", "学习和休息的时间怎么安排更合适？"],
  [/父母|家人|妈妈|爸爸|家庭|原生家庭/u, "家庭关系", "怎样分清家人的期待和自己的意愿？", "怎样跟家人谈自己的选择？"],
  [/(?<![男女小])朋友|友谊|友情|闺蜜/u, "友情", "怎么判断这段友情里彼此的需要？", "怎样跟朋友说清楚自己的想法？"],
  [/容貌|外貌|身材|长相|体重|身体形象/u, "身体形象", "怎么辨别外界评价对自己的影响？", "怎样更温和地看待自己的身体？"],
  [/自责|内疚|愧疚|羞耻|自卑|自我怀疑|不够好|否定自己|自信/u, "自我评价", "怎么分清反思和过度苛责自己？", "能陪我试着换一种看待自己的方式吗？"],
  [/愤怒|生气|气愤|发火|烦躁|恼火/u, "怒气", "怎样理解生气背后的需要？", "情绪上来时，怎样先缓一缓再回应？"],
  [/难过|委屈|伤心|失落|悲伤|想哭|孤独|孤单|低落/u, "低落的感受", "怎么分辨难过里还有哪些感受？", "难受时可以怎样向人寻求陪伴？"],
  [/焦虑|紧张|担心|害怕|恐惧|心慌|不安|慌张|想太多|内耗/u, "不安", "怎么分清眼前的问题和对未来的担心？", "紧张起来时，有什么办法能先稳住自己？"],
  [/压力|疲惫|太累|很累|耗尽|倦怠|崩溃/u, "压力", "怎么辨认压力快要超出负荷的信号？", "怎样给自己留一点喘息的空间？"],
  [/说不清|说不上来|分不清|理不清/u, "模糊的感受", "能给我几个描述感受的词来选吗？", "说不清的时候，可以从哪里开始讲？"],
  [/决定|选择|犹豫|纠结|取舍|两难/u, "选择", "可以帮我比较不同选择的代价吗？", "做决定前，我能先确认哪些信息？"],
  [/沟通|开口|说法|怎么说|怎么谈|表达|商量|协商|聊清楚/u, "沟通", "怎么判断什么时候适合聊这件事？", "能帮我想一个自然的开场白吗？"],
  [/恋爱|伴侣|[男女]朋友|另一半|相处|彼此|亲密关系|两个人|双方/u, "相处方式", "怎样看清两个人各自的需要？", "怎么找到双方都能接受的相处方式？"],
  [/约定|安排|计划|节奏|改时间/u, "安排", "哪些安排需要先确认？", "如果情况有变，怎样调整原来的安排？"],
  [/情绪|感受|心情|感觉/u, "当下的感受", "怎么给这种感受找到更准确的词？", "可以陪我慢慢理清这些感受吗？"],
];

export function sharedSuggestionTopic(context: string, candidate: string): boolean {
  return (speech.test(context) && /开场白|卡住|忘词|讲到|演练/u.test(candidate))
    || (reaction.test(context) && /回应|稳住自己|接着说|安慰/u.test(candidate))
    || (space.test(context) && space.test(candidate))
    || topics.some(([match]) => match.test(context) && match.test(candidate));
}

export function needsSafetySuggestions(current: string, reply = ""): boolean {
  // An explanation of warning signs is not evidence the reader is on scene.
  // Keep concrete disclosures and urgent advice on the protective path.
  const turn = current + "\n" + reply;
  if (/(?:辨别|判断|分辨|区分|识别|什么是|怎样算|什么算).{0,18}(?:边界|越界|界限|同意)/u.test(current)
    && !/威胁我|强迫我|逼我|我被|正在|刚刚|现在|马上|立刻|立即|急救|紧急|自杀|自伤|自残|人身安全/u.test(turn)) return false;
  return /自伤|自杀|自残|割腕|不想活|伤害自己|轻生|结束(?:自己|我的)?生命|伤害他人|想伤人|暴力|威胁|强迫(?!症|思维|行为)|胁迫|人身安全|紧急援助/u.test(turn);
}

// Follow the particular step in the answer instead of always offering another explanation.
const actions: [RegExp, string][] = [
  [/过去的自己|以前的自己|自己的进步|自身变化/u, "和过去的自己比，哪些进步容易被忽略？"],
  [/别人的评价|他人评价|外界评价|别人的看法/u, "怎么区分别人的评价和我真正看重的事？"],
  [/呼吸|放松|脚踩|落地|平静|缓一缓/u, "可以带我做一次简短的放松练习吗？"],
  [/写下|记下|记录|列出|清单|写一/u, "能举个例子，示范怎么把要点写下来吗？"],
  [/求助|找人|可信任|信任的人|寻求支持/u, "怎么向信得过的人说出需要的帮助？"],
  [/就诊|检查|医生|医院|就医/u, "就诊时怎样把情况说清楚？"],
  [/暂停|停下来|停一下|冷静/u, "如果想先暂停，什么时候适合继续？"],
  [/复述|倾听|听听|听完/u, "怎么确认自己没有误解对方的意思？"],
  [/商量|约定|协商|达成一致/u, "如果一时谈不拢，还有哪些折中的办法？"],
  [/可以说|这样说|开口|措辞|话术|告诉|直接说|表达/u, "这句话换成更口语的说法会是什么样？"],
  [/练习|试试|尝试|第一步|小步骤/u, "能把这个做法拆成更小的步骤吗？"],
  [/区分|辨别|分清|区别/u, "能用两个具体例子对比一下吗？"],
  [/选项|取舍|利弊|权衡/u, "能帮我列出每种选择要权衡的地方吗？"],
  [/身体|信号|觉察|留意|观察/u, "可以带我练习一下怎么观察吗？"],
  [/愿意听|慢慢说|听你说|我在听/u, "可以先听我把事情说完吗？"],
  [/最在意|更在意|最重要|优先|最想/u, "怎样分辨哪个部分对我更重要？"],
  [/感受|心情|感觉|情绪/u, "可以帮我找个词描述这种感受吗？"],
  [/当时|发生|经过|最近一次/u, "如果从最近的一次经历讲起，要说哪些细节？"],
  [/例子|比如|例如/u, "还有没有不一样的例子可以对照？"],
  [/需要|需求|期待/u, "可以帮我梳理这里面有哪些需要吗？"],
];

// The same topic calls for different questions when preparing a conversation
// and when responding to someone who has already reacted.
function communication(current: string, reply: string) {
  const alone = space.test(current);
  const decline = /拒绝|说不|不同意|不愿意/u.test(current);
  if (reaction.test(current) && /对方|伴侣|他|她|朋友|家人|父母/u.test(current)
    && /怎么|如何|怎样|接着|回应|接话|安慰|说什么/u.test(current)) {
    const feeling = /受伤|伤心|难过|失落|委屈/u.test(current) ? "难过" : "情绪激动";
    return [
      /听|问问|确认/u.test(reply) ? "怎么问对方最在意的是什么，又不显得在追问？"
        : `如果对方很${feeling}，能示范一句温和的回应吗？`,
      alone ? "怎么让对方知道我在乎，同时说清独处的需要？"
        : decline ? "怎样在回应对方感受的同时坚持拒绝？" : "怎样听懂对方的感受，也说出自己的需要？",
      /暂停|缓一缓|冷静/u.test(reply) ? "能陪我练习怎么暂停对话、约好再聊吗？"
        : "可以扮演对方，和我练习接下来的对话吗？",
    ];
  }
  if (alone && /疏远|误会|误解|冷落|在乎|在意|不爱|嫌弃|怕|担心/u.test(current)) {
    return [
      "怎么开口谈独处，才不容易让对方误会？",
      /约|一起|时间|陪伴/u.test(reply) ? "怎么约好独处结束后一起做点什么？" : "能帮我把独处的原因说得更自然一点吗？",
      "除了用语言解释，还有什么方式能让对方感到被在乎？",
    ];
  }
}

// Link event-specific preparation to sleep rather than treating every restless
// night as a generic sleep issue. Use controlled labels, never text excerpts.
function preparation(current: string, reply: string) {
  const event = speech.test(current) ? "上台发言" : /考试|备考|考场/u.test(current) ? "考试" : /面试/u.test(current) ? "面试" : "";
  if (!event || !/睡不着|失眠|入睡|睡不好|睡前|睡眠/u.test(current)) return;
  return [
    `睡前总想着${event}的事，怎么让脑子慢下来？`,
    /呼吸|放松/u.test(reply) ? "能带我做一个躺着就能做的呼吸练习吗？"
      : /写|清单|记下/u.test(reply) ? "睡前把担心的事写下来，写到什么程度就可以停？"
      : `为${event}做准备，今晚做到哪一步就可以休息？`,
    speech.test(current) ? "能陪我练一句不容易卡壳的开场白吗？" : `如果没睡好，${event}前怎么调整状态？`,
  ];
}

export function fallbackSuggestions(request: Conversation, reply: string): string[] {
  const report = request.kind === "report" ? request.reportContext.report.sections : null;
  const current = report
    ? [report.commonAndDifferences.text, report.adviceForBoth.text, report.nextSteps.text].join("\n")
    : request.messages.at(-1)?.content ?? "";
  const turn = current + "\n" + reply;
  if (needsSafetySuggestions(current, reply)) {
    return [
      /暴力|威胁|强迫|胁迫/u.test(turn) ? "怎样在不增加风险的情况下离开现场？" : "现在可以怎样先保证自己的安全？",
      /联系|求助|可信任/u.test(reply) ? "能帮我写一句简短的求助信息吗？" : "紧急时可以向谁求助？",
      "等待帮助时，怎么让自己更安全一点？",
    ];
  }
  const source = topics.filter(([match]) => match.test(current));
  const answer = topics.filter(([match]) => match.test(reply));
  const primary = source[0] ?? answer[0];
  const secondary = [...source, ...answer].find(topic => topic !== primary);
  const subject = primary?.[1] ?? "这件事";
  const action = actions.find(([match]) => match.test(reply))?.[1];
  if (report) {
    return [
      primary ? `报告里关于${subject}的部分，可以再解释一下吗？` : "报告里最值得留意的差异是什么？",
      action ?? secondary?.[3] ?? "怎样把报告里的建议变成一个具体约定？",
      primary?.[3] ?? "如果两个人的期待不同，怎么继续聊？",
    ];
  }
  if (/倾诉|吐槽|听我说|听我讲|(?:别|不想|不要|不用|不需要).{0,5}(?:分析|建议|办法|讲道理)/u.test(current)) {
    return [
      `关于${subject}，可以先听我慢慢说吗？`,
      /感受|心情|情绪/u.test(reply) ? "能帮我说说你听到的感受吗？" : "能用你的话复述一下刚才听到的吗？",
      "能先不分析，就陪我待一会儿吗？",
    ];
  }
  const focused = communication(current, reply) ?? preparation(current, reply);
  if (focused) return focused;
  const why = /为什么|原因|怎么回事|为何/u.test(current);
  const choice = /能不能|要不要|该不该|是不是|可以吗/u.test(current);
  const explore = primary?.[2] ?? (why ? "还有哪些可能的原因值得考虑？"
    : choice ? "做判断之前，还需要了解什么？" : "能帮我找出这里最关键的问题吗？");
  const next = primary?.[3] ?? (choice ? "有哪些不必马上决定的选项？"
    : /怎么办|怎么做|该怎么/u.test(current) ? "现在能做的最小一步是什么？" : "能用一个具体的例子说明吗？");
  return [
    explore,
    action ?? secondary?.[2] ?? (/[?？]/u.test(reply) ? `你问到的${subject}，可以从哪一点说起？` : `关于${subject}，有什么容易忽略的地方？`),
    next,
  ];
}
