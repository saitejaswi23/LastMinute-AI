import { GoogleGenerativeAI } from "@google/generative-ai";

const apiKey = import.meta.env.VITE_GEMINI_API_KEY;
console.log("Gemini key loaded:", apiKey ? "YES (" + apiKey.slice(0,6) + "...)" : "NO");
const genAI = apiKey ? new GoogleGenerativeAI(apiKey) : null;
const model = genAI ? genAI.getGenerativeModel({ model: "gemini-2.5-flash" }) : null;

const ALLOWED_PRIORITIES = ["Critical", "High", "Medium", "Low"];
const DEFAULT_RECOMMENDATIONS = [
  "Complete high priority tasks first.",
  "Take breaks between tasks.",
  "Avoid overloading your day.",
];

function extractJson(text) {
  if (typeof text !== "string") text = String(text);
  text = text.trim();
  if (text.startsWith("```")) {
    text = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    return text.slice(start, end + 1);
  }
  return text;
}

function parseJsonText(text) {
  if (text == null) return null;
  const cleaned = extractJson(text);
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    try {
      return JSON.parse(cleaned.replace(/'/g, '"'));
    } catch {
      return null;
    }
  }
}

function normalizePriority(priority, tasks) {
  if (Array.isArray(priority) && priority.length) {
    const normalized = [];
    priority.forEach((item, i) => {
      if (!item || typeof item !== "object") return;
      const taskName = item.task || "";
      let level = String(item.level || "").trim();
      level = level.charAt(0).toUpperCase() + level.slice(1).toLowerCase();
      if (!ALLOWED_PRIORITIES.includes(level)) {
        level = i === 0 ? "High" : "Medium";
      }
      normalized.push({ task: taskName, level });
    });
    if (normalized.length) return normalized;
  }
  return tasks.map((task, index) => ({
    task,
    level: index === 0 ? "High" : "Medium",
  }));
}

function normalizeSchedule(schedule, tasks) {
  if (Array.isArray(schedule) && schedule.length) {
    const normalized = schedule
      .filter((item) => item && typeof item === "object")
      .map((item) => ({
        time: String(item.time || "").trim(),
        task: item.task || "",
      }));
    if (normalized.length) return normalized;
  }
  const now = new Date();
  return tasks.map((task, i) => {
    const t = new Date(now.getTime() + i * 60 * 60 * 1000);
    return {
      time: t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      task,
    };
  });
}

function normalizeTips(tips) {
  if (Array.isArray(tips) && tips.length) {
    const filtered = tips.filter((t) => t !== null && t !== "").map((t) => String(t).trim());
    if (filtered.length) return filtered;
  }
  return [...DEFAULT_RECOMMENDATIONS];
}

function normalizeRisk(risk) {
  if (typeof risk === "string" && risk.trim()) return risk.trim();
  return "On Track";
}

function normalizeRescue(rescue, tasks) {
  rescue = rescue && typeof rescue === "object" ? rescue : {};
  const computedWorkHours = tasks.length * 2;
  const computedAvailableHours = Math.max(8 - computedWorkHours, 0);

  return {
    work_hours:
      rescue.work_hours !== undefined && rescue.work_hours !== null && rescue.work_hours !== ""
        ? String(rescue.work_hours).trim()
        : String(computedWorkHours),
    available_hours:
      rescue.available_hours !== undefined && rescue.available_hours !== null && rescue.available_hours !== ""
        ? String(rescue.available_hours).trim()
        : String(computedAvailableHours),
    status: rescue.status
      ? String(rescue.status).trim()
      : computedWorkHours <= 8
      ? "On Track"
      : "Overloaded",
    recommendation:
      Array.isArray(rescue.recommendation) && rescue.recommendation.length
        ? rescue.recommendation.filter((r) => r !== null && r !== "").map((r) => String(r).trim())
        : [...DEFAULT_RECOMMENDATIONS],
  };
}

function normalizeResult(result, tasks) {
  if (!result || typeof result !== "object") return null;
  return {
    priority: normalizePriority(result.priority, tasks),
    schedule: normalizeSchedule(result.schedule, tasks),
    tips: normalizeTips(result.tips),
    risk: normalizeRisk(result.risk),
    rescue: normalizeRescue(result.rescue, tasks),
  };
}

function deadlinePriority(taskText) {
  if (typeof taskText !== "string") taskText = String(taskText || "");
  const lower = taskText.toLowerCase();

  if (["today", "urgent", "asap", "now", "immediately"].some((k) => lower.includes(k))) {
    return "Critical";
  }
  if (["tomorrow", "by tomorrow"].some((k) => lower.includes(k))) {
    return "High";
  }
  if (["next year", "next month", "next quarter", "next semester"].some((k) => lower.includes(k))) {
    return "Low";
  }
  if (["this week", "next week", "soon"].some((k) => lower.includes(k))) {
    return "Medium";
  }

  const isoMatch = taskText.match(/(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})?)/);
  if (isoMatch) {
    const dt = new Date(isoMatch[1]);
    if (!isNaN(dt.getTime())) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const dtDate = new Date(dt);
      dtDate.setHours(0, 0, 0, 0);
      const diffDays = (dtDate - today) / (1000 * 60 * 60 * 24);
      if (diffDays <= 0) return "Critical";
      if (diffDays === 1) return "High";
      if (diffDays <= 3) return "Medium";
    }
  }

  return "Low";
}

function fallbackResponse(tasks) {
  const now = new Date();
  const schedule = tasks.map((task, i) => {
    const t = new Date(now.getTime() + i * 60 * 60 * 1000);
    return {
      time: t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      task,
    };
  });

  const workHours = tasks.length * 2;
  const availableHours = Math.max(8 - workHours, 0);
  const status = workHours <= 8 ? "On Track" : "Overloaded";

  return {
    priority: tasks.map((task) => ({ task, level: deadlinePriority(task) })),
    schedule,
    tips: [...DEFAULT_RECOMMENDATIONS],
    risk: status,
    rescue: {
      work_hours: String(workHours),
      available_hours: String(availableHours),
      status,
      recommendation: [...DEFAULT_RECOMMENDATIONS],
    },
  };
}

export async function prioritizeTasksWithAI(tasks) {
  if (!tasks || !tasks.length) {
    return {
      priority: [],
      schedule: [],
      tips: [],
      risk: "On Track",
      rescue: {
        work_hours: "0",
        available_hours: "8",
        status: "On Track",
        recommendation: [...DEFAULT_RECOMMENDATIONS],
      },
    };
  }

  if (!model) {
    return fallbackResponse(tasks);
  }

  const prompt = `
You are an AI Productivity Assistant.

Analyze the following tasks and deadlines. Use the deadline details carefully and do not overestimate distant future wording.

Tasks:
${JSON.stringify(tasks, null, 2)}

Return only valid JSON with these exact keys:
- priority: array of { task, level } objects
- level must be one of: Critical, High, Medium, Low
- schedule: array of { time, task } objects
- tips: array of short strings
- risk: short status string
- rescue: object with work_hours, available_hours, status, recommendation

Rules:
- If a task says 'today', 'urgent', 'asap', 'now', or 'immediately', set it to Critical.
- If it says 'tomorrow', set it to High.
- If it says 'this week' or 'next week', set it to Medium.
- If it says 'next month', 'next year', 'next quarter', or similar distant future references, set it to Low.
- Keep the schedule realistic and ordered by urgency.

Example output:
{"priority":[{"task":"Buy groceries (Deadline: Today)","level":"Critical"}],"schedule":[{"time":"09:00 AM","task":"Buy groceries (Deadline: Today)"}],"tips":["Finish the most urgent tasks first.","Avoid distractions."],"risk":"On Track","rescue":{"work_hours":"2","available_hours":"6","status":"On Track","recommendation":["Focus on highest priority tasks."]}}

Do not include markdown, backticks, or any extra text.
`;

  try {
    const result = await model.generateContent(prompt);
    const text = result.response.text();
    const parsed = parseJsonText(text);
    if (!parsed) throw new Error("Unable to parse JSON from AI output");

    const normalized = normalizeResult(parsed, tasks);
    if (!normalized) throw new Error("Normalized result is invalid");

    return normalized;
  } catch (e) {
    console.error("AI Error:", e);
    return fallbackResponse(tasks);
  }
}
