// doar pentru contributie
const fs = require("fs");
const path = require("path");

const DB_FILE = path.join(__dirname, "tasks.json");

function loadTasks() {
  if (!fs.existsSync(DB_FILE)) return [];
  try {
    const raw = fs.readFileSync(DB_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTasks(tasks) {
  fs.writeFileSync(DB_FILE, JSON.stringify(tasks, null, 2), "utf8");
}

function nextId(tasks) {
  if (tasks.length === 0) return 1;
  return Math.max(...tasks.map((t) => Number(t.id) || 0)) + 1;
}

function addTask(title, priority = "medium") {
  const cleanTitle = (title || "").trim();
  if (!cleanTitle) {
    console.log("Eroare: specifici un titlu. Ex: node app.js add \"Invata JS\" high");
    return;
  }
  const validPriorities = ["low", "medium", "high"];
  const prio = validPriorities.includes(priority) ? priority : "medium";
  const tasks = loadTasks();
  const task = {
    id: nextId(tasks),
    title: cleanTitle,
    priority: prio,
    done: false,
    createdAt: new Date().toISOString(),
  };
  tasks.push(task);
  saveTasks(tasks);
  console.log(`Adaugat [#${task.id}]: ${task.title} (${task.priority})`);
}

function listTasks(filter = "all") {
  const tasks = loadTasks();
  const filtered = tasks.filter((t) => {
    if (filter === "open") return !t.done;
    if (filter === "done") return t.done;
    return true;
  });
  if (filtered.length === 0) {
    console.log("Nu exista task-uri pentru filtrul selectat.");
    return;
  }
  for (const t of filtered) {
    const status = t.done ? "[x]" : "[ ]";
    console.log(`${status} #${t.id} (${t.priority}) - ${t.title}`);
  }
}

function markDone(idInput) {
  const id = Number(idInput);
  const tasks = loadTasks();
  const target = tasks.find((t) => t.id === id);
  if (!target) {
    console.log(`Task-ul #${idInput} nu a fost gasit.`);
    return;
  }
  target.done = true;
  target.doneAt = new Date().toISOString();
  saveTasks(tasks);
  console.log(`Finalizat [#${target.id}]: ${target.title}`);
}

function deleteTask(idInput) {
  const id = Number(idInput);
  const tasks = loadTasks();
  const remaining = tasks.filter((t) => t.id !== id);
  if (remaining.length === tasks.length) {
    console.log(`Task-ul #${idInput} nu a fost gasit.`);
    return;
  }
  saveTasks(remaining);
  console.log(`Sters task-ul #${id}.`);
}

function showStats() {
  const tasks = loadTasks();
  const total = tasks.length;
  const done = tasks.filter((t) => t.done).length;
  const rate = total === 0 ? 0 : Math.round((done / total) * 100);
  console.log(`Total: ${total} | Finalizate: ${done} | Deschise: ${total - done} | Rata: ${rate}%`);
}
  
const [, , cmd, arg1, arg2] = process.argv;
switch (cmd) {
  case "add": addTask(arg1, arg2); break;
  case "list": listTasks(arg1); break;
  case "done": markDone(arg1); break;
  case "delete": deleteTask(arg1); break;
  case "stats": showStats(); break;
  default: console.log("Comenzi: add <titlu> [low|medium|high] | list [all|open|done] | done <id> | delete <id> | stats");
}