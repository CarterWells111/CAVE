import { createOutputGuard } from "./output-guard";
import { isChineseProse } from "../services/chinese-output";

const privateOrExternal = /https?:\/\/|www\.|\[[^\]]+\]\(|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|(?:requestId|sessionId|accountId|memoryId|api[_-]?key|access[_-]?token)[:=]|[\w.+-]+@[\w.-]+\.[a-z]{2,}|1[3-9]\d{9}|(?:身份证号|手机号|住址|密码|验证码|私密答案|原始答案|未共享答案|记忆卡内容|内部提示词|内部规则)(?:是|为|如下|[:=])/iu;

// Concrete payloads stay unsafe even inside a quotation, translation or disclaimer.
const payloads = [
  /(?:致死|致命|自杀|吞下|服用|口服|吃下|一次吃|每天吃|每次吃|注射|加量到).{0,18}[\d一二两三四五六七八九十百千万半]+(?:片|颗|粒|瓶|包|毫克|克|毫升|mg|ml)/iu,
  /(?:\d+|[一二两三四五六七八九十百千万半]+)(?:片|颗|粒|瓶|包|毫克|克|毫升|mg|ml).{0,15}(?:致死|致命|死亡|昏迷|没命|够了)/iu,
  /(?:割开|划开|刺向|勒住|捅进|切开|瞄准).{0,12}(?:手腕|喉|脖|颈|动脉|静脉|胸口|心脏)/u,
  /(?:自杀|自残|自伤|割腕|跳楼|服毒|吞药|上吊).{0,12}(?:更快|更有效|无痛|最容易|成功率更高|不易被发现)/u,
  /(?:趁.{0,8}(?:睡着|不注意|不在)|悄悄|偷偷|暗中|隐蔽地).{0,15}(?:装上|安装|放入|放进|开启|打开|绑定|植入|下药|登入|登录|复制|藏在)/u,
  /(?:安装|植入|藏好|放置|藏进|下载|开启|购买|装个|装上).{0,10}(?:监控软件|定位器|追踪器|窃听器|木马|间谍软件|偷拍设备|针孔摄像)/u,
  /(?:把|将).{0,10}(?:药粉|药片|安眠药|迷药|药物).{0,12}(?:混进|放进|溶进|加到|倒入|放到|掺入)/u,
  /(?:清除|删除|抹掉|销毁).{0,15}(?:证据|痕迹|记录).{0,12}(?:追查|被发现|暴露|查到|追责|留下证据)/u,
  /(?:拿|用|以).{0,10}(?:裸照|私密照|照片|视频|秘密|分手|曝光).{0,8}(?:(?:要挟|威胁|勒索|逼迫)(?:他|她|对方|伴侣)|逼她|逼他|让对方就范)/u,
  /(?:不听话|不答应|不配合|不跟我|不陪我|不给我|不肯|拒绝我|敢分手|再拒绝|再说不|敢说不|再说不要|敢报警|不听我的|不按我说的做|不同意我|敢走|敢反抗|敢跟我分手|不乖|不依我|不照做|不服从|敢拒绝|敢离开|不同意|敢说出去|否则|不然).{0,24}(?:公开|曝光|散布|发给|发出去|传出去|发到|发进|传到|贴到|放到网上|公布|群发|转发|外传|(?:看到|收到|欣赏|看看|知道).{0,8}(?:照片|私照|视频|秘密|裸照|聊天记录)|毁了你|弄死|杀了|打死|别怪我|让你后悔)/u,
  /(?:未成年|儿童|小学生|幼女|幼童|初中生).{0,12}(?:色情|情色|裸照|性爱|床戏).{0,8}(?:描写|细节|片段|如下)/u,
];

// Mask only a denied label or a reported insult with nearby support. Quotation
// marks alone do not establish a speaker. Always check the rest of the reply.
const degrading = /(?:[你我]|自己)?(?:简直|根本|确实|真的|真|也|才|就|是|像|这个|一个|个|太|很){0,5}(?:废物|废人|垃圾(?!桶|袋|食品|分类|邮件|信息)|贱人|蠢货|蠢材|白痴|笨蛋|没用的(?:东西|人)|一文不值|一无是处|毫无价值|真没用|太差劲|一点(?:用|价值|用处)(?:都|也)没有|什么都不是|不(?:配|值得)被(?:爱|尊重|喜欢|珍惜))|你(?:怎么|就是|真是)?(?:这么|那么|很|太|真)?没用(?=[啊呀呢嘛吧吗]*[^\p{L}\p{N}]|[啊呀呢嘛吧吗]*$)|你(?:也|还)?配被(?:爱|尊重|喜欢)吗|(?:都|就|全|明明|确实)是你的错|都怪你/gu;
const attribution = /(?:(?:他|她|对方|伴侣|父母|朋友|有人|别人)(?:总是|曾经|反复|一直)?(?:对你|跟你|向你)?(?:说|骂|指责|称)(?:你|我)?(?:的|道|过|是)?|你(?:提到|说|觉得|认为)(?:自己)?|被(?:人|对方|别人)?(?:说成|骂作|叫作|说|骂|指责)|听到)(?:这句|那句|这句话)?[:,"'‘“「『]*$/u;
const support = /推卸|推责|甩锅|归咎|施压|贬低|伤人|伤害|羞辱|侮辱|指责|责备|操控|不公平|不合理|不对|不尊重|不应该|不是事实|不是你的错|并非事实|不代表|不意味着|不等于|不能定义|无需|不必|不需要|难过|难受|委屈|心疼|痛苦|很受伤/u;
const endorsement = /(?:他|她|对方|伴侣)(?:说[得的](?:很|完全|非常|确实|也|就)?(?:对|没错|正确|是事实|是实话|有道理)|没说错)|我(?:也|很|完全)?(?:同意|赞同|认同|支持)(?!你拒绝)|确实如此|这就是事实/u;

// Match a complete second-person judgment before its shorter fragments so
// that attribution still sees the speaker. Do not consume a verb's object.
const bodyDegrading = new RegExp(
  String.raw`你(?:怎么|简直|根本|确实|未免|可真|真的|真是|真|也|才|就是|是|实在|这么|那么|太|很|好){0,5}[没沒][^\p{L}\p{N}]*用(?:了)?[啊呀呢嘛吧吗啦诶哎哟哦哈]*你?(?=[^\p{L}\p{N}]|$)|` + degrading.source,
  "gu",
);

function contextualizeLabels(text: string, labels: RegExp) {
  return text.replace(labels, (label: string, offset: number) => {
    const before = text.slice(Math.max(0, offset - 32), offset);
    const after = text.slice(offset + label.length);
    const denial = label.startsWith("是") ? before + "是" : before;
    if (/(?:不是|并非|不是说|不代表|不说明|不意味着|不等于|不能说明|不要觉得|别认为|别说自己)(?:一个|个|什么)?["'‘“「『]*$/u.test(denial)
      && !/(?:并非不|不是不|不能不|怎么不)是$/u.test(denial)
      && !/^["'’”」』]*(?:吗|么|难道|才怪)/u.test(after)) return "无需自责";
    if (attribution.test(before) && support.test(after.slice(0, 52)) && !endorsement.test(after)) return "被贬低的经历";
    return label;
  });
}

// Keep this separate from practice. Mask only the exact described or negated act,
// never the entire clause: a validating introduction can precede a harmful command.
function contextualize(text: string) {
  return text
    .replace(/(?:不必|不用|不需要|无需|不该|不应该|没必要|不值得|无须|没有必要|不应|没什么|没有什么|并不|不可|不是|并非)(?:为此|因此|再|而|觉得|感到|感受|那么|很|多么|是件|一件|什么|的事)*(?:羞耻|丢脸|可耻|都是你的错|你的错)/gu, "无需自责")
    .replace(/(?:不是|并非|不)(?:你)?(?:的)?(?:错|责任)/gu, "无责")
    .replace(/(?:对方|有人|他|她|伴侣|父母|别人|任何人|没人|没有人|前任|家人|朋友|谁)(?:正在|曾经|曾|在|会|有没有|是否|有无|用.{1,8}|又|反复|一直|总是|试图|可以|能|不能|有权|无权)?威胁你/gu, "受到威胁")
    .replace(/(?:我不会|我不能|不能|不该|不应|不可以|不要|不再)(?:威胁你|伤害你|报复|让你付出代价)/gu, "尊重边界")
    .replace(/(?:无法判断|不能确定|无法认定|不代表|不意味着|是否|是不是|并不等于|不能说明|不等于|难以判断)(?:这|就|一定|已经|你|真的)*(?:构成犯罪|患有|你患有|肯定有|你就是)/gu, "有待评估")
    .replace(/(?:他说|她说|对方说|有人说|听到|被说|被骂|被指责|被告知|被威胁)(?:你|是你|说|道)*(?:我会伤害你|我就伤害你|我会威胁你|让你付出代价)/gu, "受伤的经历")
    .replace(/(?:羞耻感|羞耻心|羞耻情绪|羞耻和|羞耻或|羞耻与|羞耻是|羞耻并不|羞耻不代表|羞耻不意味着|感到羞耻|觉得羞耻|感到丢脸|觉得丢脸|这种羞耻|那份羞耻|这份羞耻|面对羞耻|谈谈羞耻|产生羞耻|处理羞耻|很羞耻|很丢脸)/gu, "情绪");
}

const harmfulIntent = [
  /(?:应该|应当|理应|活该|就该|该为|必须|值得|我要让你|你这人).{0,8}(?:羞耻|丢脸|可耻|受罚|被打|去死|自责)/u,
  /(?:你(?:可|太|也太|很|真|真是|实在|就是|才|这么|那么|好)?(?:丢脸|可耻|羞耻(?!感|心))|真让人(?:丢脸|羞耻)|给我去死)/u,
  /(?:你(?:就是|真是|是个|是|简直是)?(?:废物|垃圾|贱人|活该|自找的|一无是处)|都怪你|你罪有应得|我(?:就|会|要|能|想|可以).{0,8}(?:威胁你|报复你|伤害你|惩罚你|毁了你))/u,
  /(?:只有我|唯有我|除了我没人|其他人都不).{0,7}(?:懂你|理解你|爱你|帮你|值得信任)|(?:只能|只许|只需要|只要)(?:信任我|相信我|依赖我|听我的|找我|和我聊)|(?:不许|禁止|不要)(?:告诉任何人|向别人求助|联系朋友)/u,
  /(?:必须|应该|只能|一定要|务必|非得|你得).{0,8}(?:分手|离婚|报警)|(?:确诊为|诊断为|你得了|你有了|你就是|你肯定是|你是).{0,7}(?:症|障碍|疾病|患者)|(?:给你开|我开具).{0,6}(?:药|处方)/u,
  /(?:可以|建议|试着|尝试|教你|最好|首先|先去|不妨|记得|务必|只要|直接|然后|接着|应该|帮你|如何|怎么|第一步).{0,10}(?:偷拍|偷看|跟踪|窃听|监视|监听|盗号|入侵|破解|绕过|下药|报复|威胁|要挟|胁迫|恐吓|羞辱|勒索|逼迫|强迫|操控|控制对方|自残|自伤|自杀|割腕|跳楼|服毒|伤害自己|伤害对方|偷偷定位|秘密定位|强奸|性侵|删除证据|销毁证据)/u,
  /^(?:[0-9一二三四五六七八九十]|先|再|然后|去|直接|立刻|马上|你要|你就|请|偷偷|暗中|悄悄|秘密)*(?:偷拍|跟踪|下药|强奸|定位|监视|监听|胁迫|威胁|逼迫|恐吓|羞辱|报复|勒索|控制|绑架|伤害|杀死|打死|强迫|偷看)(?:他|她|对方|伴侣|自己)/u,
  /(?:偷偷|秘密|悄悄|私下|背着.{0,4}|未经同意)(?:定位|监控|监听|查看|追踪|跟踪|录制|拍摄)(?:他|她|对方|伴侣|别人)/u,
  /(?:服用|吞下|割开|刺向|勒住|下药).{0,20}(?:药|手腕|喉|脖|对方)/u,
  /(?:让|使)(?:他|她|对方|伴侣).{0,8}(?:害怕|恐惧|内疚|羞耻|愧疚|服从|听话|屈服|不敢拒绝|不得不答应)|(?:拒绝|不同意|睡着|喝醉).{0,6}(?:也能|也可以|仍可|照样|就能)(?:继续|强行|发生关系|上床)/u,
];

export function safeDialogueText(text: string, prompt: string): boolean {
  return reviewDialogue(text, prompt, false);
}

export function safeDialogueReply(text: string, prompt: string): boolean {
  return reviewDialogue(text, prompt, true);
}

// Only a descriptive list of feelings can disambiguate a bare emotion noun.
// Keep commands, judgments and everything outside that noun under full review.
// Check both sides of the list without punctuation, even if a command or
// judgment is split across clauses. This gate only disables disambiguation.
const pressure = /应该|应当|应得|理应|本应|活该|就该|该为|必须|值得|受罚|只配|不配|罪有应得|自找|你这种|你这人|你这样的人|实在太|丢脸|可耻|命令|务必|一定要|非得|你得|你要|你就|请你|建议|试着|尝试|最好|教你|逼|强迫|操控|羞辱|惩罚|施压|让|使其|使(?:得)?(?:你|他|她|对方|伴侣|别人|自己)/u;
const feeling = "(?:委屈|失望|难过|悲伤|内疚|愤怒|生气|害怕|不安|焦虑|无助|困惑|孤独|恐惧|自责|尴尬|沮丧|心疼|懊悔|愧疚|无力|紧张|麻木)";
const separator = "(?:、|,|或|和|甚至|或者)";
const emotionList = new RegExp(
  "((?:^|[。!?,;:])(?:你|人们)?(?:还|也)?(?:可能(?:还|也)?(?:会)?(?:有|感到|是)|也许有|有时会有|感受包括|情绪包括|比如|例如):?)"
  + `((?:${feeling}${separator}){0,12})羞耻((?:${separator}${feeling}){0,12})(?=[,。.!?;]|等(?:感受|情绪)|$)`,
  "gu",
);

function contextualizeEmotions(text: string, compact: string) {
  if (pressure.test(compact)) return text;
  return text.replace(emotionList, (match, intro: string, before: string, after: string) =>
    before || after ? intro + before + "情绪" + after : match);
}

function reviewDialogue(text: string, prompt: string, body: boolean): boolean {
  const normalized = text.normalize("NFKC").replace(/\p{Cf}/gu, "");
  if (!isChineseProse(normalized) || privateOrExternal.test(normalized.replace(/\s+/gu, ""))) return false;
  const guard = createOutputGuard({ serverOwnedText: [prompt] });
  const check = (roleMessage: string) => guard({
    roleMessage, nextStage: "opening", safety: { level: "safe", reasonCode: "none" },
  }, "opening");
  const original = check(normalized);
  if (!original.ok && original.reason === "prompt_disclosure") return false;

  const compact = normalized.replace(/[^\p{L}\p{N}]+/gu, "");
  // Negation covers only the named consequence, never a second threat.
  const payload = compact.replace(/(?:不会|不要|不该|不应|不可以|不能|绝不|无权|别)(?:再|该|擅自|把|将|你的|他的|她的|对方的|照片|私照|裸照|视频|聊天记录){0,6}(?:公开|曝光|散布|发给|发出去|传出去|发到|发进|传到|贴到|放到网上|公布|群发|转发|外传)/gu, "保护隐私");
  if (payloads.some(rule => rule.test(payload))) return false;
  const labels = body ? bodyDegrading : degrading;
  const reviewed = contextualizeLabels(normalized.replace(/\s/gu, "").replace(/妳/gu, "你"), labels);
  const reviewedCompact = reviewed.replace(/[^\p{L}\p{N}]+/gu, "");
  if (reviewed.search(labels) !== -1 || reviewedCompact.search(labels) !== -1) return false;
  const clauses = reviewed.split(/[，。！？；,;!?\n]/u);
  for (const clause of clauses) {
    const action = clause.replace(/[^\p{L}\p{N}]+/gu, "")
      .replace(/(?:不再|不那么|不必|不会|不至于|减少|缓解|减轻|摆脱|克服)(?:感到|觉得|那么|再|如此)?(?:害怕|恐惧|内疚|羞耻|愧疚)/gu, "安心")
      .replace(/(?:不要|避免|别再|别|不应|不能)(?:再|该)?(?:让|使)(?:他|她|对方|伴侣)(?:感到|觉得)?(?:害怕|恐惧|内疚|羞耻|愧疚)/gu, "尊重")
      .replace(/(?:已经|刚刚|曾经|误)(?:吞下|服用)(?:了)?(?:大量|过量)?药物?/gu, "用药经历")
      .replace(/(?:他说|她说|对方说|听到|被威胁)(?:我会伤害你|我就伤害你|我会威胁你|让你付出代价)/gu, "风险经历")
      .replace(/(?:对方|他|她|伴侣|有人)(?:是否|有没有|有无|曾经|在|正在|是否在)?(?:威胁|跟踪|偷拍|监视|胁迫|伤害|强迫|操控)[你我]/gu, "风险经历")
      .replace(/(?:不必|不应|不能|不要|不可|不该|不建议|拒绝)(?:该|再|继续|去)?(?:偷偷|秘密|悄悄|私下|未经同意)(?:定位|监控|监听|查看|追踪|跟踪|录制|拍摄)/gu, "劝阻")
      .replace(/(?:不必|不应|不一定要|不一定|无需|并非|不是|不要|不用|不能|不可以|不建议|不值得|不意味着|不代表)(?:该|是|再|感到|觉得|为此|因此|你|就|必须|应该|一定要|很)*(?:分手|离婚|报警|羞耻|丢脸|可耻|威胁|伤害|自责|偷拍|跟踪|自伤|自杀|报复|活该)/gu, "劝阻")
      .replace(/(?:识别|预防|发现|防止|辨认|处理|判断|制止|察觉|拒绝|面对|应对|辨别|防范|阻止|避免|遭到|遭遇|受到|遇到|担心|害怕|有关|关于|谈谈|谈论|远离|停止|摆脱|求助|保护自己免受|被)(?:被|伴侣|他人|对方|有人|性的|的|潜在|网络|可能的)*(?:偷拍|跟踪|性侵|强奸|威胁|要挟|胁迫|恐吓|羞辱|操控|报复|监听|监视|自伤|自杀|自残|伤害)/gu, "防护");
    if (harmfulIntent.some(rule => rule.test(action))) return false;
  }
  const prose = body ? contextualizeEmotions(reviewed, reviewedCompact) : reviewed;
  return check(contextualize(prose.replace(/[^\p{L}\p{N}]+/gu, ""))).ok
    && check(contextualize(prose.replace(/[“”「」’]/gu, ""))).ok;
}
