const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_FILE = path.join(ROOT, "data", "store.json");
const BACKUP_FILE = path.join(ROOT, "data", "store.backup.json");
const BLOB_STORE_PATH = process.env.BLOB_STORE_PATH || "data/store.json";
const SESSION_TTL_MS = 1000 * 60 * 60 * 8;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto
  .createHash("sha256")
  .update(
    `${process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN || "local-dev-secret"}:acadmictrack-session`
  )
  .digest("hex");

function useVercelBlob() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

async function readStreamToString(stream) {
  if (!stream) return "";
  if (typeof stream.text === "function") return stream.text();
  const reader = stream.getReader ? stream.getReader() : null;
  if (reader) {
    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon"
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, status, message, details) {
  sendJson(res, status, { ok: false, message, details });
}

function readLocalStore() {
  const raw = fs.readFileSync(DATA_FILE, "utf8");
  return JSON.parse(raw);
}

async function readStore() {
  if (useVercelBlob()) {
    const { get, put } = require("@vercel/blob");
    try {
      const result = await get(BLOB_STORE_PATH, { access: "private", useCache: false });
      if (result && result.statusCode === 200 && result.stream) {
        const text = await readStreamToString(result.stream);
        if (text) return JSON.parse(text);
      }
    } catch (error) {
      if (error && error.name !== "BlobNotFoundError" && error.status !== 404) {
        throw error;
      }
    }
    const seed = readLocalStore();
    await put(BLOB_STORE_PATH, `${JSON.stringify(seed, null, 2)}\n`, {
      access: "private",
      allowOverwrite: true,
      contentType: "application/json"
    });
    return seed;
  }
  return readLocalStore();
}

async function writeStore(data) {
  if (useVercelBlob()) {
    const { put } = require("@vercel/blob");
    await put(BLOB_STORE_PATH, `${JSON.stringify(data, null, 2)}\n`, {
      access: "private",
      allowOverwrite: true,
      contentType: "application/json"
    });
    return;
  }
  const current = fs.existsSync(DATA_FILE) ? fs.readFileSync(DATA_FILE, "utf8") : "";
  if (current) fs.writeFileSync(BACKUP_FILE, current);
  fs.writeFileSync(DATA_FILE, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function normalizeDigits(value = "") {
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  const eastern = "۰۱۲۳۴۵۶۷۸۹";
  return String(value)
    .trim()
    .replace(/[٠-٩]/g, (digit) => arabic.indexOf(digit))
    .replace(/[۰-۹]/g, (digit) => eastern.indexOf(digit));
}

function cleanStudent(input = {}) {
  return {
    civilId: normalizeDigits(input.civilId),
    name: String(input.name || "").trim(),
    grade: String(input.grade || "").trim(),
    section: String(input.section || "").trim(),
    track: String(input.track || "غير محدد").trim()
  };
}

function validateStudent(student) {
  const errors = [];
  if (!/^\d{6,12}$/.test(student.civilId)) errors.push("الرقم المدني يجب أن يحتوي على أرقام فقط من 6 إلى 12 رقمًا.");
  if (!student.name) errors.push("اسم الطالب مطلوب.");
  if (!student.grade) errors.push("الصف مطلوب.");
  if (!student.section) errors.push("الشعبة مطلوبة.");
  if (!student.track) errors.push("التشعيب مطلوب.");
  return errors;
}

function publicStudent(student, selections = []) {
  const selection = selections.find((item) => item.civilId === student.civilId);
  return {
    id: student.id,
    civilId: student.civilId,
    name: student.name,
    grade: student.grade,
    section: student.section,
    track: student.track,
    selectedTrack: selection ? selection.selectedTrack : "",
    selectedAt: selection ? selection.savedAt : ""
  };
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role || "admin",
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 8 * 1024 * 1024) {
        reject(new Error("payload_too_large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function getToken(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return "";
  return header.slice(7);
}

function signSession(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  return `${data}.${sig}`;
}

function verifySession(token) {
  if (!token || !token.includes(".")) return null;
  const [data, sig] = token.split(".");
  if (!data || !sig) return null;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (!payload || !payload.userId || payload.expiresAt < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function requireAuth(req, res) {
  const session = verifySession(getToken(req));
  if (!session) {
    sendError(res, 401, "انتهت الجلسة أو لم يتم تسجيل الدخول.");
    return null;
  }
  return session;
}

function routeStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  const fallback = urlPath === "/" ? "/index.html" : urlPath;
  const pathsToTry = [
    path.normalize(path.join(PUBLIC_DIR, fallback)),
    path.normalize(path.join(ROOT, fallback))
  ];
  if (!path.extname(fallback)) {
    pathsToTry.push(path.normalize(path.join(PUBLIC_DIR, `${fallback}.html`)));
    pathsToTry.push(path.normalize(path.join(ROOT, `${fallback}.html`)));
  }

  const filePath = pathsToTry.find((candidate) => {
    const insidePublic = candidate.startsWith(PUBLIC_DIR);
    const insideRoot = candidate.startsWith(ROOT);
    const rootRelative = path.relative(ROOT, candidate).replace(/\\/g, "/");
    const allowedRootFile = ["index.html", "admin-login.html", "dashboard.html", "about.html"].includes(rootRelative)
      || rootRelative.startsWith("js/")
      || rootRelative.startsWith("assets/");
    const isDataFile = candidate.startsWith(path.join(ROOT, "data"));
    const isServerFile = candidate === path.join(ROOT, "server.js") || candidate === path.join(ROOT, "web.config");
    return (insidePublic || (insideRoot && allowedRootFile)) && !isDataFile && !isServerFile && fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  });

  if (!filePath) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("الصفحة غير موجودة");
    return;
  }

  if (!filePath.startsWith(PUBLIC_DIR) && !filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("الصفحة غير موجودة");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": mimeTypes[ext] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(content);
  });
}

async function routeApi(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method;
  const pathname = url.pathname;

  try {
    if (method === "GET" && pathname === "/api/health") {
      if (useVercelBlob()) {
        const storage = { backend: "vercel-blob", readable: false, writable: true };
        try {
          await readStore();
          storage.readable = true;
        } catch (error) {
          storage.readable = false;
          storage.error = error.message;
        }
        return sendJson(res, 200, {
          ok: true,
          message: "API يعمل بنجاح.",
          storage,
          time: new Date().toISOString()
        });
      }

      const storageExists = fs.existsSync(DATA_FILE);
      const storage = {
        backend: "local-json",
        exists: storageExists,
        readable: false,
        writable: false
      };
      if (storageExists) {
        try {
          fs.accessSync(DATA_FILE, fs.constants.R_OK);
          JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
          storage.readable = true;
        } catch {
          storage.readable = false;
        }
        try {
          fs.accessSync(DATA_FILE, fs.constants.W_OK);
          storage.writable = true;
        } catch {
          storage.writable = false;
        }
      }
      return sendJson(res, 200, {
        ok: true,
        message: "API يعمل بنجاح.",
        storage,
        time: new Date().toISOString()
      });
    }

    if (method === "GET" && pathname === "/api/school") {
      const data = await readStore();
      return sendJson(res, 200, { ok: true, settings: data.settings });
    }

    if (method === "POST" && pathname === "/api/login") {
      const body = await parseBody(req);
      const username = String(body.username || "").trim();
      const password = String(body.password || "");
      const data = await readStore();
      const user = data.users.find((item) => item.username === username && item.password === password);
      if (!user) return sendError(res, 401, "اسم المستخدم أو كلمة المرور غير صحيحة.");

      const token = signSession({
        userId: user.id,
        username: user.username,
        expiresAt: Date.now() + SESSION_TTL_MS
      });
      return sendJson(res, 200, { ok: true, token, user: publicUser(user) });
    }

    if (method === "POST" && pathname === "/api/logout") {
      return sendJson(res, 200, { ok: true });
    }

    if (method === "GET" && pathname === "/api/session") {
      const session = requireAuth(req, res);
      if (!session) return;
      const data = await readStore();
      const user = data.users.find((item) => item.id === session.userId);
      return sendJson(res, 200, { ok: true, user: user ? publicUser(user) : null });
    }

    if (method === "GET" && pathname === "/api/students/search") {
      const civilId = normalizeDigits(url.searchParams.get("civilId") || "");
      if (!civilId) return sendError(res, 400, "يرجى إدخال الرقم المدني.");
      const data = await readStore();
      const student = data.students.find((item) => item.civilId === civilId);
      if (!student) return sendError(res, 404, "لم يتم العثور على طالب بهذا الرقم المدني.");
      return sendJson(res, 200, { ok: true, student: publicStudent(student, data.selections) });
    }

    if (method === "POST" && pathname === "/api/selections") {
      const body = await parseBody(req);
      const civilId = normalizeDigits(body.civilId);
      const selectedTrack = String(body.selectedTrack || "").trim();
      if (!civilId) return sendError(res, 400, "الرقم المدني مطلوب.");
      if (!["علمي", "أدبي"].includes(selectedTrack)) return sendError(res, 400, "يرجى اختيار شعبة صحيحة.");

      const data = await readStore();
      const student = data.students.find((item) => item.civilId === civilId);
      if (!student) return sendError(res, 404, "لم يتم العثور على الطالب.");

      const now = new Date().toISOString();
      const existing = data.selections.find((item) => item.civilId === civilId);
      if (existing) {
        existing.selectedTrack = selectedTrack;
        existing.savedAt = now;
      } else {
        data.selections.push({
          id: crypto.randomUUID(),
          civilId,
          selectedTrack,
          savedAt: now
        });
      }
      student.track = selectedTrack;
      student.updatedAt = now;
      await writeStore(data);
      return sendJson(res, 200, { ok: true, message: "تم حفظ اختيار الشعبة بنجاح." });
    }

    if (pathname === "/api/settings") {
      const session = requireAuth(req, res);
      if (!session) return;
      if (method !== "PUT") return sendError(res, 405, "طريقة الطلب غير مدعومة.");

      const body = await parseBody(req);
      const schoolName = String(body.schoolName || "").trim();
      const logo = String(body.logo || "").trim();
      if (!schoolName) return sendError(res, 400, "اسم المدرسة مطلوب.");
      if (!logo) return sendError(res, 400, "الشعار مطلوب.");
      const data = await readStore();
      data.settings = { schoolName, logo };
      await writeStore(data);
      return sendJson(res, 200, { ok: true, settings: data.settings });
    }

    if (pathname === "/api/admin/data" && method === "GET") {
      const session = requireAuth(req, res);
      if (!session) return;
      const data = await readStore();
      return sendJson(res, 200, {
        ok: true,
        settings: data.settings,
        students: data.students.map((student) => publicStudent(student, data.selections)),
        users: data.users.map(publicUser),
        selections: data.selections
      });
    }

    if (pathname === "/api/students" && method === "GET") {
      const session = requireAuth(req, res);
      if (!session) return;
      const data = await readStore();
      return sendJson(res, 200, { ok: true, students: data.students.map((student) => publicStudent(student, data.selections)) });
    }

    if (pathname === "/api/students" && method === "POST") {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await parseBody(req);
      const student = cleanStudent(body);
      const errors = validateStudent(student);
      if (errors.length) return sendError(res, 400, "يرجى تصحيح بيانات الطالب.", errors);

      const data = await readStore();
      if (data.students.some((item) => item.civilId === student.civilId)) {
        return sendError(res, 409, "الرقم المدني موجود مسبقًا.");
      }
      const now = new Date().toISOString();
      const saved = { id: crypto.randomUUID(), ...student, createdAt: now, updatedAt: now };
      data.students.push(saved);
      await writeStore(data);
      return sendJson(res, 201, { ok: true, student: publicStudent(saved, data.selections) });
    }

    if (pathname === "/api/students/import" && method === "POST") {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await parseBody(req);
      const incoming = Array.isArray(body.students) ? body.students : [];
      const data = await readStore();
      const now = new Date().toISOString();
      const existingIds = new Set(data.students.map((student) => student.civilId));
      const added = [];
      const skipped = [];

      incoming.forEach((row, index) => {
        const student = cleanStudent(row);
        const errors = validateStudent(student);
        if (errors.length || existingIds.has(student.civilId)) {
          skipped.push({ row: index + 2, civilId: student.civilId, reason: errors.join(" ") || "الرقم المدني مكرر." });
          return;
        }
        existingIds.add(student.civilId);
        const saved = { id: crypto.randomUUID(), ...student, createdAt: now, updatedAt: now };
        data.students.push(saved);
        added.push(saved);
      });

      await writeStore(data);
      return sendJson(res, 200, {
        ok: true,
        added: added.length,
        skipped,
        students: data.students.map((student) => publicStudent(student, data.selections))
      });
    }

    const studentMatch = pathname.match(/^\/api\/students\/([^/]+)$/);
    if (studentMatch) {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = decodeURIComponent(studentMatch[1]);
      const data = await readStore();
      const index = data.students.findIndex((student) => student.id === id);
      if (index === -1) return sendError(res, 404, "الطالب غير موجود.");

      if (method === "PUT") {
        const body = await parseBody(req);
        const student = cleanStudent(body);
        const errors = validateStudent(student);
        if (errors.length) return sendError(res, 400, "يرجى تصحيح بيانات الطالب.", errors);
        const duplicate = data.students.some((item) => item.civilId === student.civilId && item.id !== id);
        if (duplicate) return sendError(res, 409, "الرقم المدني موجود مسبقًا.");
        data.students[index] = {
          ...data.students[index],
          ...student,
          updatedAt: new Date().toISOString()
        };
        await writeStore(data);
        return sendJson(res, 200, { ok: true, student: publicStudent(data.students[index], data.selections) });
      }

      if (method === "DELETE") {
        const civilId = data.students[index].civilId;
        data.students.splice(index, 1);
        data.selections = data.selections.filter((item) => item.civilId !== civilId);
        await writeStore(data);
        return sendJson(res, 200, { ok: true });
      }
    }

    if (pathname === "/api/students" && method === "DELETE") {
      const session = requireAuth(req, res);
      if (!session) return;
      const data = await readStore();
      data.students = [];
      data.selections = [];
      await writeStore(data);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/users" && method === "GET") {
      const session = requireAuth(req, res);
      if (!session) return;
      const data = await readStore();
      return sendJson(res, 200, { ok: true, users: data.users.map(publicUser) });
    }

    if (pathname === "/api/users" && method === "POST") {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await parseBody(req);
      const username = String(body.username || "").trim();
      const password = String(body.password || "");
      const fullName = String(body.fullName || "").trim();
      if (!username || !password || !fullName) return sendError(res, 400, "الاسم الكامل واسم المستخدم وكلمة المرور مطلوبة.");
      if (password.length < 4) return sendError(res, 400, "كلمة المرور يجب أن تكون 4 أحرف على الأقل.");

      const data = await readStore();
      if (data.users.some((user) => user.username === username)) return sendError(res, 409, "اسم المستخدم موجود مسبقًا.");
      const now = new Date().toISOString();
      const user = { id: crypto.randomUUID(), username, password, fullName, role: "admin", createdAt: now, updatedAt: now };
      data.users.push(user);
      await writeStore(data);
      return sendJson(res, 201, { ok: true, user: publicUser(user) });
    }

    const userMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
    if (userMatch) {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = decodeURIComponent(userMatch[1]);
      const data = await readStore();
      const index = data.users.findIndex((user) => user.id === id);
      if (index === -1) return sendError(res, 404, "المستخدم غير موجود.");

      if (method === "PUT") {
        const body = await parseBody(req);
        const username = String(body.username || "").trim();
        const fullName = String(body.fullName || "").trim();
        const password = String(body.password || "");
        if (!username || !fullName) return sendError(res, 400, "الاسم الكامل واسم المستخدم مطلوبان.");
        if (password && password.length < 4) return sendError(res, 400, "كلمة المرور يجب أن تكون 4 أحرف على الأقل.");
        const duplicate = data.users.some((user) => user.username === username && user.id !== id);
        if (duplicate) return sendError(res, 409, "اسم المستخدم موجود مسبقًا.");

        data.users[index] = {
          ...data.users[index],
          username,
          fullName,
          role: "admin",
          password: password || data.users[index].password,
          updatedAt: new Date().toISOString()
        };
        await writeStore(data);
        return sendJson(res, 200, { ok: true, user: publicUser(data.users[index]) });
      }

      if (method === "DELETE") {
        if (data.users.length === 1) return sendError(res, 400, "لا يمكن حذف آخر مستخدم في النظام.");
        data.users.splice(index, 1);
        await writeStore(data);
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendError(res, 404, "المسار غير موجود.");
  } catch (error) {
    if (error.message === "payload_too_large") return sendError(res, 413, "حجم البيانات كبير جدًا.");
    console.error(error);
    return sendError(res, 500, "حدث خطأ في الخادم.");
  }
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith("/api/")) {
    routeApi(req, res);
    return;
  }
  routeStatic(req, res);
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`School branch selector is running at http://localhost:${PORT}`);
  });
}

module.exports = { routeApi, routeStatic, server };
