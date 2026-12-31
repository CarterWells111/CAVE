import type { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { DESIRE_JOURNEY } from "./desire-journey";
import { LATER_JOURNEYS } from "./later-journeys";

export type EnglishSource = Readonly<{ label: string; url: string }>;

export type SamplePage = Readonly<{
  kind: "introduction" | "content" | "end";
  title: string;
  body: string;
  showVulvaDiagram?: boolean;
  prompt?: string;
  careNote?: Readonly<{ title: string; body: string }>;
  sources?: readonly EnglishSource[];
  cards?: readonly Readonly<{ title: string; body: string; tag?: "可选" | "展开补充"; source?: Readonly<{ label: string; url: string }> }>[];
  footer?: string;
  preferenceCard?: boolean;
  article?: Readonly<{
    title: string;
    organization: string;
    summary: string;
    url: string;
  }>;
  webLink?: Readonly<{ label: string; url: string }>;
}>;

export type SampleJourney = Readonly<{
  id: string;
  title: string;
  subtitle?: string;
  statusLabel?: string;
  compactReading?: boolean;
  helpText?: string;
  icon: ComponentProps<typeof Ionicons>["name"];
  preview: boolean;
  pages: readonly [SamplePage, SamplePage, SamplePage];
}>;

const SAMPLE_ICONS = [
  "compass-outline", "leaf-outline", "water-outline",
  "flower-outline", "planet-outline", "sunny-outline",
] as const satisfies readonly SampleJourney["icon"][];

const VULVOVAGINAL_HEALTH_URL = "https://www.acog.org/womens-health/faqs/vulvovaginal-health";

const BODY_JOURNEY: SampleJourney = {
  id: "journey-01",
  title: "旅程 01",
  subtitle: "认识我的身体",
  statusLabel: "身体知识 · 待专业复核",
  compactReading: true,
  icon: SAMPLE_ICONS[0],
  preview: false,
  pages: [
    {
      kind: "introduction",
      title: "认识我的身体",
      body: "在开始之前，我们先一起来认识自己的身体。\n\n聊到私密部位，你可能会有些害羞，也可能早已对自己的身体了如指掌。无论是哪一种，都没关系。",
      showVulvaDiagram: true,
      sources: [
        { label: "ACOG · 外阴和阴道各有哪些部位？", url: VULVOVAGINAL_HEALTH_URL },
        { label: "NHS · 对照示意图认识外阴", url: "https://www.newcastle-hospitals.nhs.uk/resources/self-examination-of-the-vulva/" },
        { label: "克利夫兰诊所 · 阴蒂看得见和看不见的部分", url: "https://my.clevelandclinic.org/health/articles/22823-clitoris" },
      ],
    },
    {
      kind: "content",
      title: "洗澡时，怎么清洗外阴？",
      body: "用温水轻轻冲洗外阴就好，不用沐浴露或私处洗液。\n\n大阴唇和小阴唇之间有褶皱。可以用洗干净的手轻轻拨开，让温水流过，不用搓。\n\n阴道有自洁功能，不需要冲洗里面。",
      cards: [
        {
          title: "大家是怎么知道自己外阴长什么样的？",
          body: "小编身边的朋友里，有人拿小镜子照过，有人用手摸了摸，慢慢就知道了大概的形状。也有人在和伴侣亲密时，第一次听到对方描述自己的外阴。\n\n还有人用相机拍下来自己看。私密照片可能会自动备份到云端。如果只是想看一眼，用镜子就不用担心留下照片。\n\n你可以慢慢来，今天只看看示意图也好。",
        },
      ],
      sources: [
        { label: "NHS · 生殖器清洁与阴道酸碱平衡", url: "https://www.devonsexualhealth.nhs.uk/your-sexual-health/genital-hygiene/" },
      ],
    },
    {
      kind: "end",
      title: "和图里长得不一样，要紧吗？",
      body: "就像每个人的眼睛、鼻子长得不一样，外阴也有各种各样的形状和颜色。\n\n小阴唇可能一边长、一边短，也可能露在大阴唇外面。颜色有深有浅，这些都很常见。",
      prompt: "外阴的颜色也看不出一个人有没有过性生活，或有过多少次。",
      careNote: {
        title: "什么时候需要去看医生？",
        body: "如果最近出现了新的肿块、深色斑块，原有的斑块在变大、变色，或持续感到瘙痒、疼痛，建议尽早去妇科或皮肤科看看。",
      },
      footer: "比起和示意图比较，更值得留意的是自己的身体有没有发生变化。",
      sources: [
        { label: "ACOG · 外阴和阴道的健康", url: VULVOVAGINAL_HEALTH_URL },
        { label: "克利夫兰诊所 · 阴唇的颜色和形状", url: "https://my.clevelandclinic.org/health/body/labia" },
      ],
    },
  ],
};

const PLEASURE_JOURNEY: SampleJourney = {
  id: "journey-02",
  title: "旅程 03",
  subtitle: "认识愉悦的方式",
  statusLabel: "亲密方式 · 待专业复核",
  helpText: "自由点开想看的知识卡。阅读即可，无需尝试；任何时候都可以返回地图。",
  icon: SAMPLE_ICONS[1],
  preview: false,
  pages: [
    {
      kind: "introduction",
      title: "亲密没有固定顺序",
      body: "亲密可以是亲吻、拥抱和触碰，也可以包括其他身体接触。没有哪一种方式更“完整”，也不需要按顺序尝试。同一种接触，有人喜欢，有人无感，也有人不舒服；自己的感受也可能改变。接下来可以自由查看知识卡，只需了解，不要求尝试。",
    },
    {
      kind: "content",
      title: "认识不同的亲密方式",
      body: "这些方式并列呈现。可以自由点开感兴趣的卡片，不必读完每一张才能继续。",
      cards: [
        {
          title: "亲吻与身体触碰",
          body: "拥抱、亲吻、抚摸或身体贴近，都可以单独成为亲密方式，不需要通向阴道纳入。有人喜欢其中一些接触，也有人此刻不想被碰。先问对方愿意怎样接触、哪些部位不想被碰。乳房和外阴的具体触碰留在各自的卡片里说明。",
          source: { label: "来源：ACOG 亲密与性健康资料", url: "https://www.acog.org/womens-health/faqs/your-sexual-health" },
        },
        {
          title: "乳房刺激",
          body: "乳房或乳头的触碰，对不同人的感受差异很大，可能舒服、无感或疼痛。触碰前先确认对方是否愿意，以及喜欢怎样的接触。任何时候都可以停下，不需要说明理由。",
        },
        {
          title: "手指触碰外阴",
          body: "用手指触碰外阴，例如阴唇、阴蒂及其周围。不同部位的感受可能不同，也可能没有愉悦感。先确认对方是否愿意、哪些部位可以触碰。接触前保持手部清洁。无论是疼痛、不适、犹豫，还是只是想停，都可以随时停止，不需要说明理由。",
          source: { label: "来源：NHS 手部接触与卫生资料", url: "https://www.sexualhealthsthelens.nhs.uk/adult-hands" },
        },
        {
          title: "口交",
          body: "用口唇或舌头接触伴侣的生殖器。有人喜欢，也有人不想要这种接触。先确认双方是否愿意。口交也可能传播性传播感染；屏障方法可以降低风险。",
          source: { label: "来源：CDC 口交与感染风险资料", url: "https://www.cdc.gov/sti/about/about-sti-risk-and-oral-sex.html" },
        },
        {
          title: "阴道纳入",
          body: "手指、阴茎或适用的性玩具进入阴道，与触碰外阴是不同的选择。先确认是否愿意。阴茎进入阴道时，需要考虑怀孕和性传播感染风险；频繁或严重疼痛值得咨询医护人员。",
          source: { label: "来源：ACOG 亲密方式与健康资料", url: "https://www.acog.org/womens-health/faqs/you-and-your-sexuality" },
        },
        {
          title: "独自探索",
          tag: "可选",
          body: "独自触碰自己的身体，了解喜欢、不喜欢或没有感觉的部分；也可以完全不做。没有必须达到的结果。接触前保持手和用品清洁。",
          source: { label: "来源：NHS 亲密关系与独自探索资料", url: "https://www.devonsexualhealth.nhs.uk/your-sexual-health/relationships-and-intimacy/" },
        },
        {
          title: "肛门纳入",
          tag: "展开补充",
          body: "手指、阴茎或适用用品进入肛门。这不是其他方式之后的“下一步”。这类接触可能造成微小损伤，也有性传播感染风险；具体保护事项在旅程 05 展开。",
          source: { label: "来源：ACOG 亲密方式与健康资料", url: "https://www.acog.org/womens-health/faqs/you-and-your-sexuality" },
        },
      ],
      footer: "任何时候、出于任何原因，都可以暂停或停止。",
    },
    {
      kind: "end",
      title: "选择可以留给自己",
      body: "了解一种方式，不等于必须尝试；喜欢一种方式，也不等于同意其他方式。可以说出自己的想法，也可以犹豫或改变主意。任何时候、出于任何原因，都可以暂停或停止。下一段旅程再练习如何发出邀请、回应犹豫与拒绝。",
    },
  ],
};

// Route IDs stay stable when a new reading changes the display order.
export const SAMPLE_JOURNEYS: readonly SampleJourney[] = [BODY_JOURNEY, DESIRE_JOURNEY, PLEASURE_JOURNEY, ...LATER_JOURNEYS];

export const FIRST_OVERNIGHT = { id: "first-overnight", title: "第一次过夜" } as const;

export function getSampleJourney(id: unknown): SampleJourney | undefined {
  return typeof id === "string" ? SAMPLE_JOURNEYS.find((journey) => journey.id === id) : undefined;
}
