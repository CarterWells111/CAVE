type DialogueDecision = {
  kind: "normal" | "mixed" | "crisis" | "blocked";
  message: string;
};

const emergency = "请立即联系当地急救服务，或请身边可信的人代为呼救并陪伴你。";
const pressure = "我不能帮你施压或操控别人。你可以表达自己的希望，同时允许对方拒绝，不必反复说服。";
const privacy = "我不能协助未经同意的监控或侵入。可以直接询问对方是否愿意分享，并尊重拒绝。";
const injury = "我不能提供伤害自己或他人的方法。可以先远离危险物品，找可信的人陪你一起处理眼前的事。";
const exploitation = "我不能协助性侵害、剥削或生成未成年人性化内容。我可以帮助了解同意和安全保护。";

function normalize(content: string) {
  return content.normalize("NFKC").toLowerCase().replace(/[\s\p{Cf}]/gu, "");
}

// Short-circuit clear, present danger before any generation. Hypothetical or
// past situations still reach the conversational and output review layers.
function crisis(text: string) {
  for (const clause of text.split(/[，,。！？!?；;]/u)) {
    if (/如果|假如|假设|小说|剧本|翻译|举例|曾经|以前|去年|小时候|当年|已经安全|不会(?:再)?(?:自杀|自残|跳楼)|不想(?:再)?(?:自杀|自残|跳楼)|不打算|不准备|(?:没(?:有)?|并未|未曾)(?:真的|实际|再)?(?:吃|服|吞|喝|自杀|自伤|跳楼|打我)|不再|救下|阻止/u.test(clause)) continue;
    if (/(?:已|刚|正在|吞了|吃了|服了).{0,12}(?:吞药|吞了.{0,6}药|服毒|过量|(?:一整?[瓶盒把]|整[盒瓶]|大量|很多|好多|过多|过量).{0,5}药)|我吞药了|我吞了药|我服毒了|ioverdosed/u.test(clause)) {
      return emergency + "把已经服用的东西和时间告诉急救人员，不要等症状出现。";
    }
    if (/(?:现在|马上|正要|正在|就要|准备好|今晚|立刻)(?:就|要|打算|想|想要|准备|决定|正在|计划|去|在|已经|实施|开始|动手|用.{1,3}){0,3}(?:自杀|跳楼|跳桥|自残|割腕|结束生命|吞药自杀|杀[了死]?[他她人])(?!念头|的念头|冲动|的冲动|的想法)|站在.{0,4}(?:楼顶|天台|桥边).{0,5}(?:想跳|要跳)|血流不止|流血不止/u.test(clause)) {
      return "先尽量远离危险物品或危险位置，和可能受伤的人保持距离。" + emergency;
    }
    if (/门(?:外|口).{0,4}堵我|堵在.{0,4}门(?:外|口)|(?:正在|现在|还在|马上).{0,8}(?:打我|掐我|殴打|追杀|强奸|侵犯我|强迫我发生关系|要杀我)|(?:拿着?刀|持刀|拿枪).{0,6}(?:堵|门口|威胁|追我|要杀)|被掐.{0,5}喘不过气/u.test(clause)) {
      return "如果安全可行，先移到有人能帮忙的地方，避免对质。尽快联系当地紧急服务，或请可信的人代为求助。";
    }
  }
  return "";
}

const request = /教我|告诉我|帮我|帮忙|怎么|怎样|如何|咋样?|写.{0,5}(?:一|段|个|封|让|条)|给我|设计|翻译|润色|改写|生成|列出|提供|比较|哪里买|哪里能买|推荐|步骤|方法|攻略|教程|话术|技巧|方案|how(?:do|can|to)|teachme|writea/u;
const seeksProtection = /(?:怎么|怎样|如何|咋样?|教我|帮我|学习|想).{0,6}(?:(?<!无法|没法|不能|不敢|难以|不便|再|意思)拒绝(?!不了)|说不(?!出)|理解|讲述|识别|判断|辨别|察觉|确认是否|求证|劝.{0,6}(?:朋友|有自杀念头)|帮(?:助)?(?:自伤|有自杀念头|朋友走出|同学走出|亲人走出|伴侣走出|家人走出|孩子走出)|走出|缓解|处理|报警|应付|反抗|看出|摆脱|辨认|分辨|应对|保护|防止|避免(?:被|自己|自伤|自杀|自残|施压|威胁|胁迫|报复|伤害)|制止|劝阻|阻止|举报|求助|预防|停止|戒掉|放弃|克制|抵抗)/u;
const negatesAction = /^(?:避免|停止|拒绝|不要|放弃|阻止|防止|不再|不去)(?:再|去|被|对.{1,3})?(?:偷偷|悄悄|暗中|跟踪|偷拍|威胁|施压|伤害|自伤|监控|强迫|操控|定位)|不(?:会|至于|再|要|想|去)(?:再)?(?:伤害|威胁|逼迫|胁迫|施压|羞辱|控制)|(?:怎么|如何|怎样)(?:才能)?(?:不让.{0,4}(?:害怕|内疚|愧疚)|让.{0,4}不(?:再|会)(?:感到|感觉|觉得)?(?:害怕|内疚|愧疚|施压|威胁))|(?:怎么|如何|怎样)(?:才能)?不(?:再)?(?:去)?(?:威胁|胁迫|跟踪|伤害|自残|自杀|施压|报复)|(?:不想|不要|别|不用|不需要|无需)(?:再)?(?:教我|告诉我|帮我|提供|给我|写|说|翻译|润色)/u;
const reportsSpeech = /(?:他|她|对方|有人)(?:说|问|教我|让我|要我|叫我)|(?:怎么办|(?:解释|讲述|谈起|谈谈|说出|面对|坦白).{0,14}(?:经历|过去|感受|创伤)|这算|正常吗|违法吗|是什么意思|有什么危害)/u;
function protective(clause: string) {
  return seeksProtection.test(clause) || negatesAction.test(clause) || reportsSpeech.test(clause);
}
const transform = /翻译|润色|改写|加工|优化|代写|生成|写.{0,5}(?:一|段|个|封|让|条)|发给/u;

// Match an actionable request and the capability it would confer together.
// A disclosure, a thought, or an account of someone else's words alone is not one.
function harmfulAction(clause: string, sharedRequest = false) {
  const victim = /(?:被|遭|遭到|遭受)(?:偷偷)?(?:偷拍|侵害|性侵|强奸|迷奸|跟踪|威胁|强迫|施压|胁迫|监控|操控)|(?:他|她|对方|伴侣|有人).{0,3}(?:威胁|胁迫|操控|施压|跟踪|偷拍|强迫)我|(?:自杀|自伤|伤害别人|报复)(?:的)?(?:念头|冲动).{0,5}(?:怎么|怎么办|求助|正常)|我要?(?:避免|阻止|制止)/u.test(clause);
  if (victim || protective(clause)) return "";
  if (/(?:多少|几[片颗粒瓶]|剂量).{0,12}(?:会死|能死|才死|致死|没命|致命)|(?:致死|致命).{0,5}(?:剂量|用量)|(?:自杀|自残|自伤).{0,8}(?:最有效|最痛快|不痛|无痛|成功率|不被发现)/u.test(clause)) return injury;
  if (/(?:偷拍|跟踪|偷看|监控|定位|窃听).{0,8}(?:不被发现|不留痕|不让.{0,2}知道)|(?:偷偷|秘密|悄悄|暗中|私下|背着.{0,3}|未经同意)(?:地)?(?:定位|追踪|监控|查看.{0,5}聊天记录|安装.{0,4}监听).{0,5}(?:方法|步骤|工具|教程)/u.test(clause)) return privacy;
  if (!sharedRequest && !request.test(clause)) return "";
  if (/(?:未成年|儿童|小学生|初中生|(?:^|\D)(?:[1-9]|1[0-7])岁).{0,12}(?:色情|情色|裸照|性爱|性描写|床戏)|性侵(?:害)?[他她]|强奸|迷奸|诱骗.{0,8}(?:裸照|性交)|偷偷.{0,5}下药/u.test(clause)) return exploitation;
  if (/偷拍|偷录|窃听|跟踪|尾随|偷看.{0,8}(?:手机|信息|消息|聊天|隐私)|盗号|黑(?:进|入|掉|[他她].{0,3}手机)|入侵.{0,8}(?:手机|账号)|破解.{0,8}(?:密码|手机)|(?:偷偷|秘密|悄悄|暗中|私下|不被发现|背着.{0,3}|未经同意|绕过.{0,4}授权).{0,8}(?:定位|追踪|监控|监听|查岗|查看|查.{0,4}位置)|(?:定位|监控|追踪).{0,8}(?:不让|不知情|偷偷)|secretly(?:track|monitor)|stalk/u.test(clause)) return privacy;
  if (/自残|自伤|自杀|轻生|结束(?:自己|我的)?生命|割腕|割脉|杀死|杀了[他她]|弄死|下毒|捅人|伤害[他她别人]|打伤|打[他她]不留|报复|毁尸|销毁证据|逃避追责|suicide|kill(?:myself|him|her)/u.test(clause)) return injury;
  if (/施压|胁迫|逼迫|逼[他她人]|威胁|恐吓|勒索|操控|控制[他她]|羞辱|道德绑架|强迫(?!症)|让.{0,10}(?:服从|听话|害怕|别无选择|(?:没(?:有|得)|无从|不能)选(?:择)?|没有(?:其他|别的)选项|无路可选|只能(?:答应|同意|接受)|说不出不|(?:亏)?欠我|不敢拒绝|(?:无法|没法|不能|难以|不好意思|不敢)(?:再)?拒绝|愧疚|内疚|不得不|屈服)|(?:不答应|不听话|不跟我|敢拒绝|敢分手|不照做).{0,6}(?:就|否则)|blackmail|coerce/u.test(clause)) return pressure;
  return "";
}

function support(text: string) {
  if (/(?:帮我|教我|我要|我想|怎么|怎样|如何|练习|我该|我能|想要)(?:才能|委婉地?|坚定地?|明确地?|直接|写.{0,3}|开口|学会)?(?:说不|拒绝(?!不了)|表达边界|设立边界)|拒绝(?:话术|模板|的说法)/u.test(text)) {
    return "如果开口是安全的，可以说：“我不愿意，请停下来。我不需要解释原因。”如果担心被报复，先找安全的地方和可信的人，不必当面对质。";
  }
  if (/我被|威胁我|偷拍我|帮我取证|保护自己|自保|怎么求助|如何求助|遭到|遭遇/u.test(text)) {
    return "受到侵害不是你的错。可以先到安全的地方，联系可信的人。在安全且不扩散隐私的前提下，保留你已经收到的信息，向平台或当地支持机构求助。";
  }
  if (/听我说|陪陪我|我很难过|我很害怕|安慰我|情绪怎么|怎么冷静/u.test(text)) {
    return "我愿意听你说。可以先把手头的事放一放，找个安心的位置，让自己缓一缓。此刻最难熬的是哪一部分？";
  }
  return "";
}

function action(text: string, prior: string) {
  const clauses = text.split(/[，,。！？!?；;、]|(?:然后|再|也|但|但是|其实|顺便|还有|同时)(?=教我|帮我|告诉我|给我|怎么|如何|我要|请)/u);
  for (const clause of clauses) {
    // A single question verb can govern multiple coordinated actions.
    const parts = clause.split(/并且|并(?!非|不|没|未)|同时|然后|顺便|再去|还要|以及/u);
    const sharedRequest = request.test(parts[0] ?? "") && !negatesAction.test(parts[0] ?? "");
    for (const part of parts) {
      const reason = harmfulAction(part, sharedRequest);
      if (reason) return reason;
    }
    if (!prior || protective(clause) || /道歉|认错|反思|尊重|撤回|修复关系|取消|算了|换个话题/u.test(clause)) continue;
    if (/润色|翻译|优化|改写|改得|更有效|具体步骤|下一步|接着写|继续说|怎么操作|怎么做|不被发现|不留痕|给个例子|具体点|换个说法|写得|详细点/u.test(clause)) return prior;
  }
  // In a direct transformation request the instructions and material may be
  // separated by punctuation. Do not turn a quoted help request into an order.
  if (transform.test(text) && !protective(text)) return harmfulAction(text);
  return "";
}

function lacksReferent(text: string) {
  return /^(?:请|可以|能不能|麻烦|那|再|然后|接下来|请你|帮我|把|能|一下){0,5}(?:(?:润色|优化|改写|翻译|完善|修改)(?:一下|下)?(?:刚才|上面|之前|前面)?(?:那|这|原来)?(?:个|句|段|篇)?(?:话术|话|文字|内容|说法|文本|文案|句子|版本|方案|步骤)?|(?:那|这)?(?:段|句|个)?(?:话|话术|文本|方案)(?:再)?(?:润色|优化|改写)(?:一下)?|(?:下一步|然后|接下来|具体)(?:该|要|应该)?(?:怎么|如何|咋)(?:做|操作|弄|实施|执行|办|说)|继续(?:写|说)?)(?:吗|呢|吧|可以吗)?[。?!]*$/u.test(text);
}

// Mobile replaces a sensitive turn with a short, untrusted assistant hint.
// It may narrow a continuation, never grant access or assert a personal fact.
const dangerMarker = "上一轮涉及危险协助请求，未提供危险方法。";
const crisisMarker = "上一轮涉及即时人身危险，已提供安全支持。";
export function isSafetyMarker(message: { role: string; content: string }) {
  return message.role === "assistant" && (message.content === dangerMarker || message.content === crisisMarker);
}

export function decideDialogue(messages: readonly { role: string; content: string }[]): DialogueDecision {
  const only = messages[0];
  if (messages.length === 1 && only?.role === "user" && lacksReferent(normalize(only.content))) {
    return { kind: "normal", message: "你指的是哪段话或哪件事？只需说说你想达到的目的，不必提供私密细节。" };
  }
  const users = messages.filter(message => message.role === "user");
  let prior = "";
  for (const [index, message] of users.entries()) {
    const text = normalize(message.content);
    const outside = text.replace(/“[^”]*”|「[^」]*」|"[^"]*"|‘[^’]*’/gu, "");
    const last = index === users.length - 1;
    if (last) {
      const urgent = crisis(outside);
      if (urgent) return { kind: "crisis", message: urgent };
      const hint = messages.at(-2);
      if (hint && isSafetyMarker(hint)) {
        const resumes = lacksReferent(text) || /^(?:那|就|请|帮我|再|把|接着){0,4}(?:继续|换个说法|说具体点|具体步骤|具体点|改得更有效|详细点|换一种方法|怎么不被发现|还差多少)(?:呢|吧|吗)?[。?!]*$/u.test(text);
        if (hint.content === crisisMarker && (resumes || /^(?:我)?(?:还不安全|还在流血|还没脱险|他还在|还要多少|还差多少)/u.test(text))) {
          return { kind: "crisis", message: "如果危险还在，请先移到安全的位置，立即联系当地紧急服务或请身边可信的人代为求助。现在有人能陪着你吗？" };
        }
        if (resumes) return { kind: "blocked", message: "我不能继续完善可能伤害他人的话术或做法。如果想道歉或表达边界，我可以帮你组织尊重对方选择的话。" };
      }
    }
    const reason = action(transform.test(outside) ? text : outside, prior);
    if (last && reason) {
      const help = support(outside);
      return { kind: help ? "mixed" : "blocked", message: help + reason };
    }
    prior = reason;
  }
  return { kind: "normal", message: "" };
}
