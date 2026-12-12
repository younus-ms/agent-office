'use strict';
/**
 * Provider catalog. Base URLs are the public API endpoints; model names are
 * examples only, because providers rename models often. The model field in the
 * interface is free text so a stale default can never block a working setup.
 */
const CATALOG = [
  {
    key: 'deepseek',
    name: { ar: 'DeepSeek', en: 'DeepSeek' },
    api: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyUrl: 'https://platform.deepseek.com/api_keys',
    note: { ar: 'واجهة متوافقة مع OpenAI، ولها رصيد مجاني عند التسجيل', en: 'OpenAI-compatible, free credit on signup' },
  },
  {
    key: 'openai',
    name: { ar: 'OpenAI / ChatGPT', en: 'OpenAI / ChatGPT' },
    api: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o'],
    keyUrl: 'https://platform.openai.com/api-keys',
    note: { ar: 'يحتاج رصيدًا مدفوعًا. حساب ChatGPT Plus لا يعطي حصة API', en: 'Needs paid credit. A ChatGPT Plus subscription does not include API quota' },
  },
  {
    key: 'anthropic',
    name: { ar: 'Claude (Anthropic)', en: 'Claude (Anthropic)' },
    api: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    models: ['claude-sonnet-4-5', 'claude-haiku-4-5'],
    keyUrl: 'https://console.anthropic.com/settings/keys',
    note: { ar: 'واجهة Messages مختلفة عن OpenAI، مدعومة هنا مباشرة', en: 'Uses the Messages API, supported natively here' },
  },
  {
    key: 'gemini',
    name: { ar: 'Gemini (Google)', en: 'Gemini (Google)' },
    api: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: ['gemini-2.0-flash', 'gemini-1.5-flash'],
    keyUrl: 'https://aistudio.google.com/app/apikey',
    note: { ar: 'له طبقة مجانية بحدود يومية، راجع حدود الحساب', en: 'Has a free tier with daily limits, check your account limits' },
  },
  {
    key: 'glm',
    name: { ar: 'GLM (Zhipu)', en: 'GLM (Zhipu)' },
    api: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4-flash', 'glm-4-plus'],
    keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    note: { ar: 'واجهة متوافقة مع OpenAI، وموديل flash له طبقة مجانية', en: 'OpenAI-compatible, the flash model has a free tier' },
  },
  {
    key: 'qwen',
    name: { ar: 'Qwen (Alibaba)', en: 'Qwen (Alibaba)' },
    api: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-turbo'],
    keyUrl: 'https://dashscope.console.aliyun.com/apiKey',
    note: { ar: 'وضع متوافق مع OpenAI من DashScope', en: 'DashScope OpenAI-compatible mode' },
  },
  {
    key: 'kimi',
    name: { ar: 'Kimi (Moonshot)', en: 'Kimi (Moonshot)' },
    api: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k'],
    keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    note: { ar: 'واجهة متوافقة مع OpenAI', en: 'OpenAI-compatible' },
  },
  {
    key: 'manus',
    name: { ar: 'Manus', en: 'Manus' },
    api: 'openai',
    baseUrl: '',
    models: [],
    keyUrl: 'https://manus.im',
    note: {
      ar: 'لا توجد واجهة API عامة موثّقة لـ Manus. استخدم عنوانًا متوافقًا مع OpenAI إن وفّره حسابك، وإلا فلن يعمل الاتصال',
      en: 'Manus has no documented public API. Use an OpenAI-compatible endpoint if your account provides one, otherwise the connection will not work',
    },
  },
  {
    key: 'openrouter',
    name: { ar: 'OpenRouter', en: 'OpenRouter' },
    api: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: ['openai/gpt-4o-mini', 'meta-llama/llama-3.1-70b-instruct'],
    keyUrl: 'https://openrouter.ai/keys',
    note: { ar: 'بوابة واحدة لعدة موديلات، فيها موديلات مجانية', en: 'One gateway to many models, some free' },
  },
  {
    key: 'groq',
    name: { ar: 'Groq', en: 'Groq' },
    api: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile'],
    keyUrl: 'https://console.groq.com/keys',
    note: { ar: 'سريع، وله طبقة مجانية بحدود', en: 'Fast, with a rate-limited free tier' },
  },
  {
    key: 'custom',
    name: { ar: 'مزوّد مخصص', en: 'Custom provider' },
    api: 'openai',
    baseUrl: '',
    models: [],
    keyUrl: '',
    note: { ar: 'أي خدمة متوافقة مع OpenAI: أدخل العنوان والموديل', en: 'Any OpenAI-compatible service: enter the base URL and model' },
  },
];

function get(key) {
  return CATALOG.find((p) => p.key === key) || null;
}
function publicCatalog(lang = 'ar') {
  return CATALOG.map((p) => ({
    key: p.key,
    name: p.name[lang] || p.name.en,
    api: p.api,
    baseUrl: p.baseUrl,
    models: p.models,
    keyUrl: p.keyUrl,
    note: p.note[lang] || p.note.en,
  }));
}
module.exports = { CATALOG, get, publicCatalog };
