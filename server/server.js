require("dotenv").config();

process.on("uncaughtException", function(err) {
    console.error("UNCAUGHT:", err.message);
});
process.on("unhandledRejection", function(err) {
    console.error("UNHANDLED:", err.message);
});

var express = require("express");
var http = require("http");
var socketio = require("socket.io");
var cors = require("cors");
var bcrypt = require("bcryptjs");
var jwt = require("jsonwebtoken");
var path = require("path");
var Pool = require("pg").Pool;
var webpush = require("web-push");

var app = express();
var server = http.createServer(app);
var io = socketio(server);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../client")));

var SECRET = process.env.JWT_SECRET || "DEV_SECRET_KEY";
var DATABASE_URL = process.env.DATABASE_URL;

// ================= WEB PUSH SETUP =================
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails(
        process.env.VAPID_SUBJECT || "mailto:test@test.com",
        process.env.VAPID_PUBLIC_KEY,
        process.env.VAPID_PRIVATE_KEY
    );
    console.log("✅ Web Push configured");
}

// ================= DATABASE =================
var pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

pool.on("error", function(err) {
    console.error("DB POOL ERROR:", err.message);
});

// ================= AUTH MIDDLEWARE =================
function verifyToken(req, res, next) {
    var token = req.headers["authorization"];
    if (!token) return res.status(401).json({ error: "No token" });
    try {
        var decoded = jwt.verify(token, SECRET);
        req.userId = decoded.id;
        next();
    } catch (e) {
        return res.status(401).json({ error: "Invalid token" });
    }
}

// ================= VAPID PUBLIC KEY =================
app.get("/api/vapidPublicKey", function(req, res) {
    res.send(process.env.VAPID_PUBLIC_KEY || "");
});

// ================= PUSH SUBSCRIPTION =================
app.post("/api/subscribe", verifyToken, async function(req, res) {
    try {
        await pool.query(
            "UPDATE users SET push_subscription=$1 WHERE id=$2",
            [JSON.stringify(req.body.subscription), req.userId]
        );
        res.json({ success: true });
    } catch (e) {
        console.error("SUBSCRIBE ERROR:", e.message);
        res.json({ error: "Failed" });
    }
});

async function sendPushToUser(userId, title, body) {
    try {
        var result = await pool.query(
            "SELECT push_subscription FROM users WHERE id=$1", [userId]
        );
        if (result.rows.length === 0) return;
        var sub = result.rows[0].push_subscription;
        if (!sub) return;
        var subscription = JSON.parse(sub);
        var payload = JSON.stringify({
            title: title, body: body,
            icon: "https://cdn-icons-png.flaticon.com/512/134/134914.png"
        });
        await webpush.sendNotification(subscription, payload);
    } catch (e) {
        if (e.statusCode === 410 || e.statusCode === 404) {
            await pool.query("UPDATE users SET push_subscription=NULL WHERE id=$1", [userId]);
        }
    }
}

// ================= REGISTER =================
app.post("/api/register", async function(req, res) {
    try {
        if (!req.body.username || !req.body.password || !req.body.pattern) {
            return res.json({ error: "Missing data" });
        }
        var hashed = await bcrypt.hash(req.body.password, 10);
        await pool.query(
            "INSERT INTO users(username, password, bio, pattern) VALUES($1, $2, $3, $4)",
            [req.body.username, hashed, req.body.bio || "", req.body.pattern]
        );
        res.json({ success: true });
    } catch (e) {
        console.error("REGISTER ERROR:", e.message);
        res.json({ error: "Username exists or DB error" });
    }
});

// ================= LOGIN =================
app.post("/api/login", async function(req, res) {
    try {
        var result = await pool.query(
            "SELECT * FROM users WHERE username=$1", [req.body.username]
        );
        if (result.rows.length === 0) return res.json({ error: "Invalid login" });
        var user = result.rows[0];
        var valid = await bcrypt.compare(req.body.password, user.password);
        if (!valid || user.pattern !== req.body.pattern) {
            return res.json({ error: "Wrong credentials" });
        }
        var token = jwt.sign({ id: user.id }, SECRET);
        res.json({
            success: true, token: token,
            user: { id: user.id, username: user.username, bio: user.bio }
        });
    } catch (e) {
        console.error("LOGIN ERROR:", e.message);
        res.json({ error: "Server error" });
    }
});

// ================= USERS =================
app.get("/api/users", verifyToken, async function(req, res) {
    try {
        var result = await pool.query("SELECT id, username, bio FROM users ORDER BY username ASC");
        res.json(result.rows);
    } catch (e) { res.json([]); }
});

// ================= FRIEND REQUEST =================
app.post("/api/friend-request", verifyToken, async function(req, res) {
    try {
        if (!req.body.receiverId) return res.json({ error: "Missing receiver" });
        if (req.body.receiverId === req.userId) return res.json({ error: "Cannot add yourself" });

        var already = await pool.query(
            "SELECT * FROM friends WHERE user_id=$1 AND friend_id=$2",
            [req.userId, req.body.receiverId]
        );
        if (already.rows.length > 0) return res.json({ error: "Already friends" });

        var pending = await pool.query(
            "SELECT * FROM friend_requests WHERE sender_id=$1 AND receiver_id=$2 AND status='pending'",
            [req.userId, req.body.receiverId]
        );
        if (pending.rows.length > 0) return res.json({ error: "Request already sent" });

        await pool.query(
            "INSERT INTO friend_requests(sender_id, receiver_id, status) VALUES($1, $2, 'pending')",
            [req.userId, req.body.receiverId]
        );

        var sender = await pool.query("SELECT username FROM users WHERE id=$1", [req.userId]);
        var senderName = sender.rows.length > 0 ? sender.rows[0].username : "Someone";

        io.emit("newFriendRequest", { receiverId: req.body.receiverId });
        sendPushToUser(req.body.receiverId, "طلب صداقة جديد 📩", senderName + " أرسل لك طلب صداقة");
        res.json({ success: true });
    } catch (e) {
        console.error("FRIEND REQUEST ERROR:", e.message);
        res.json({ error: "Failed" });
    }
});

// ================= GET FRIEND REQUESTS =================
app.get("/api/friend-requests/:userId", verifyToken, async function(req, res) {
    try {
        var result = await pool.query(
            "SELECT fr.id, fr.sender_id, u.username, u.bio " +
            "FROM friend_requests fr JOIN users u ON fr.sender_id = u.id " +
            "WHERE fr.receiver_id=$1 AND fr.status='pending' ORDER BY fr.created_at DESC",
            [req.params.userId]
        );
        res.json(result.rows);
    } catch (e) { res.json([]); }
});

// ================= ACCEPT FRIEND =================
app.post("/api/friend-accept", verifyToken, async function(req, res) {
    try {
        var request = await pool.query(
            "SELECT * FROM friend_requests WHERE id=$1", [req.body.requestId]
        );
        if (request.rows.length === 0) return res.json({ error: "Not found" });
        var r = request.rows[0];
        await pool.query("INSERT INTO friends(user_id, friend_id) VALUES($1, $2) ON CONFLICT DO NOTHING", [r.sender_id, r.receiver_id]);
        await pool.query("INSERT INTO friends(user_id, friend_id) VALUES($1, $2) ON CONFLICT DO NOTHING", [r.receiver_id, r.sender_id]);
        await pool.query("UPDATE friend_requests SET status='accepted' WHERE id=$1", [req.body.requestId]);
        io.emit("friendAccepted", { user1: r.sender_id, user2: r.receiver_id });
        res.json({ success: true });
    } catch (e) { res.json({ error: "Failed" }); }
});

// ================= REJECT FRIEND =================
app.post("/api/friend-reject", verifyToken, async function(req, res) {
    try {
        await pool.query("UPDATE friend_requests SET status='rejected' WHERE id=$1", [req.body.requestId]);
        res.json({ success: true });
    } catch (e) { res.json({ error: "Failed" }); }
});

// ================= GET FRIENDS =================
app.get("/api/friends/:userId", verifyToken, async function(req, res) {
    try {
        var result = await pool.query(
            "SELECT u.id, u.username, u.bio FROM friends f JOIN users u ON f.friend_id = u.id WHERE f.user_id=$1 ORDER BY u.username ASC",
            [req.params.userId]
        );
        res.json(result.rows);
    } catch (e) { res.json([]); }
});

// ================= GET PRIVATE MESSAGES =================
app.get("/api/messages/:u1/:u2", verifyToken, async function(req, res) {
    try {
        var result = await pool.query(
            "SELECT * FROM messages WHERE ((sender_id=$1 AND receiver_id=$2) OR (sender_id=$2 AND receiver_id=$1)) AND group_id IS NULL ORDER BY created_at ASC",
            [req.params.u1, req.params.u2]
        );
        res.json(result.rows);
    } catch (e) { res.json([]); }
});

// ================= CREATE GROUP =================
app.post("/api/groups/create", verifyToken, async function(req, res) {
    try {
        if (!req.body.name) return res.json({ error: "Group name required" });
        var result = await pool.query(
            "INSERT INTO groups(name, admin_id) VALUES($1, $2) RETURNING *",
            [req.body.name, req.userId]
        );
        var group = result.rows[0];
        await pool.query("INSERT INTO group_members(group_id, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING", [group.id, req.userId]);
        res.json({ success: true, group: group });
    } catch (e) {
        console.error("CREATE GROUP ERROR:", e.message);
        res.json({ error: "Failed" });
    }
});

// ================= GET MY GROUPS =================
app.get("/api/groups", verifyToken, async function(req, res) {
    try {
        var result = await pool.query(
            "SELECT g.id, g.name, g.admin_id, " +
            "(SELECT COUNT(*) FROM group_members gm2 WHERE gm2.group_id = g.id) as member_count " +
            "FROM group_members gm JOIN groups g ON gm.group_id = g.id " +
            "WHERE gm.user_id=$1 ORDER BY g.name ASC",
            [req.userId]
        );
        res.json(result.rows);
    } catch (e) { res.json([]); }
});

// ================= ADD MEMBER TO GROUP =================
app.post("/api/groups/add-member", verifyToken, async function(req, res) {
    try {
        var group = await pool.query("SELECT * FROM groups WHERE id=$1 AND admin_id=$2", [req.body.groupId, req.userId]);
        if (group.rows.length === 0) return res.json({ error: "Not admin" });
        var friendship = await pool.query("SELECT * FROM friends WHERE user_id=$1 AND friend_id=$2", [req.userId, req.body.userId]);
        if (friendship.rows.length === 0) return res.json({ error: "Must be friends first" });
        await pool.query("INSERT INTO group_members(group_id, user_id) VALUES($1, $2) ON CONFLICT DO NOTHING", [req.body.groupId, req.body.userId]);
        res.json({ success: true });
    } catch (e) { res.json({ error: "Failed" }); }
});

// ================= GROUP MEMBERS =================
app.get("/api/groups/:groupId/members", verifyToken, async function(req, res) {
    try {
        var result = await pool.query(
            "SELECT u.id, u.username, u.bio FROM group_members gm JOIN users u ON gm.user_id = u.id WHERE gm.group_id=$1 ORDER BY u.username",
            [req.params.groupId]
        );
        res.json(result.rows);
    } catch (e) { res.json([]); }
});

// ================= GROUP MESSAGES =================
app.get("/api/groups/:groupId/messages", verifyToken, async function(req, res) {
    try {
        var result = await pool.query(
            "SELECT m.*, u.username as sender_name FROM messages m JOIN users u ON m.sender_id = u.id WHERE m.group_id=$1 ORDER BY m.created_at ASC",
            [req.params.groupId]
        );
        res.json(result.rows);
    } catch (e) { res.json([]); }
});

// ================= SOCKET.IO =================
io.on("connection", function(socket) {
    socket.on("join", function(userId) {
        socket.userId = userId;
        io.emit("user-online", userId);
    });

    socket.on("privateMessage", async function(data) {
        try {
            var check = await pool.query("SELECT * FROM friends WHERE user_id=$1 AND friend_id=$2", [data.senderId, data.receiverId]);
            if (check.rows.length === 0) return;
            await pool.query("INSERT INTO messages(sender_id, receiver_id, text) VALUES($1, $2, $3)", [data.senderId, data.receiverId, data.text]);
            io.emit("privateMessage", data);
            sendPushToUser(data.receiverId, "رسالة جديدة 💬", data.senderName + ": " + data.text);
        } catch (e) { console.error("SOCKET MSG ERROR:", e.message); }
    });

    socket.on("groupMessage", async function(data) {
        try {
            var member = await pool.query("SELECT * FROM group_members WHERE group_id=$1 AND user_id=$2", [data.groupId, data.senderId]);
            if (member.rows.length === 0) return;
            await pool.query("INSERT INTO messages(sender_id, group_id, text) VALUES($1, $2, $3)", [data.senderId, data.groupId, data.text]);
            var members = await pool.query("SELECT user_id FROM group_members WHERE group_id=$1 AND user_id != $2", [data.groupId, data.senderId]);
            io.emit("groupMessage", data);
            var i;
            for (i = 0; i < members.rows.length; i++) {
                sendPushToUser(members.rows[i].user_id, "رسالة في القروب 👥", data.senderName + ": " + data.text);
            }
        } catch (e) { console.error("GROUP MSG ERROR:", e.message); }
    });

    socket.on("disconnect", function() {
        if (socket.userId) io.emit("user-offline", socket.userId);
    });
});

// ================= START =================
var PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", function() {
    console.log("✅ ChitChat Pro running on port " + PORT);
});
