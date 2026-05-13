var socket = io();
var currentUser = null;
var activeTarget = null;
var isGroupChat = false;
var unreadCount = 0;
var cachedUsers = [];
var currentPattern = [];
var isRegisterMode = false;
var socketReady = false;

// ================= AJAX HELPERS =================
function ajaxPost(url, data, callback) {
    var xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.setRequestHeader("Content-Type", "application/json;charset=UTF-8");
    var token = localStorage.getItem("chitchat_token");
    if (token) xhr.setRequestHeader("Authorization", token);
    xhr.onreadystatechange = function() {
        if (xhr.readyState === 4) {
            try { callback(JSON.parse(xhr.responseText)); }
            catch (e) { callback({ error: "Bad response" }); }
        }
    };
    xhr.send(JSON.stringify(data));
}

function ajaxGet(url, callback) {
    var xhr = new XMLHttpRequest();
    xhr.open("GET", url, true);
    var token = localStorage.getItem("chitchat_token");
    if (token) xhr.setRequestHeader("Authorization", token);
    xhr.onreadystatechange = function() {
        if (xhr.readyState === 4) {
            try { callback(JSON.parse(xhr.responseText)); }
            catch (e) { callback([]); }
        }
    };
    xhr.send();
}

// ================= PATTERN LOCK =================
var canvas, ctx, patternPoints = [], selectedPoints = [];
var currentPointer = null, isDrawing = false, dotRadius = 16;

function initPatternCanvas() {
    canvas = document.getElementById("pattern-canvas");
    if (!canvas) return;
    ctx = canvas.getContext("2d");
    patternPoints = []; selectedPoints = []; currentPattern = [];
    currentPointer = null; isDrawing = false;

    var gap = 85, offset = 45, id = 1, x, y;
    for (y = 0; y < 3; y++) {
        for (x = 0; x < 3; x++) {
            patternPoints.push({ x: offset + (x * gap), y: offset + (y * gap), id: id });
            id++;
        }
    }
    drawPattern();
    canvas.ontouchstart = patternStart;
    canvas.ontouchmove = patternMove;
    canvas.ontouchend = patternEnd;
    canvas.onmousedown = patternStart;
    canvas.onmousemove = patternMove;
    document.onmouseup = patternEnd;
}

function clearPattern() {
    selectedPoints = []; currentPattern = []; currentPointer = null; isDrawing = false;
    drawPattern();
}

function patternStart(e) {
    e.preventDefault(); clearPattern(); isDrawing = true;
    addPointFromEvent(e); drawPattern();
}
function patternMove(e) {
    if (!isDrawing) return;
    e.preventDefault();
    currentPointer = getEventPos(e);
    addPointFromEvent(e); drawPattern();
}
function patternEnd() {
    if (!isDrawing) return;
    isDrawing = false; currentPointer = null; drawPattern();
}

function getEventPos(e) {
    var rect = canvas.getBoundingClientRect();
    var s = e.touches ? e.touches[0] : e;
    return { x: s.clientX - rect.left, y: s.clientY - rect.top };
}

function addPointFromEvent(e) {
    var pos = getEventPos(e), i;
    for (i = 0; i < patternPoints.length; i++) {
        var p = patternPoints[i];
        var dx = pos.x - p.x, dy = pos.y - p.y;
        if (Math.sqrt(dx * dx + dy * dy) <= dotRadius) {
            if (!isPointSelected(p.id)) {
                selectedPoints.push(p);
                currentPattern.push(String(p.id));
                if (navigator.vibrate) navigator.vibrate(30);
            }
            break;
        }
    }
}

function isPointSelected(id) {
    var i;
    for (i = 0; i < selectedPoints.length; i++) {
        if (selectedPoints[i].id === id) return true;
    }
    return false;
}

function drawPattern() {
    if (!ctx) return;
    var i;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (selectedPoints.length > 0) {
        ctx.beginPath(); ctx.strokeStyle = "#00a884"; ctx.lineWidth = 5;
        ctx.moveTo(selectedPoints[0].x, selectedPoints[0].y);
        for (i = 1; i < selectedPoints.length; i++) {
            ctx.lineTo(selectedPoints[i].x, selectedPoints[i].y);
        }
        if (isDrawing && currentPointer) ctx.lineTo(currentPointer.x, currentPointer.y);
        ctx.stroke();
    }

    for (i = 0; i < patternPoints.length; i++) {
        var pt = patternPoints[i], active = isPointSelected(pt.id);
        ctx.beginPath(); ctx.arc(pt.x, pt.y, dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = active ? "#00a884" : "#555"; ctx.fill();
        ctx.beginPath(); ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = active ? "#fff" : "#ccc"; ctx.fill();
    }
}

// ================= AUTH =================
function showRegisterMode() {
    isRegisterMode = true;
    document.getElementById("bio").style.display = "block";
    document.getElementById("btn-login").style.display = "none";
    document.getElementById("btn-register").innerHTML = "تأكيد التسجيل";
    document.getElementById("btn-back-login").style.display = "block";
}

function showLoginMode() {
    isRegisterMode = false;
    document.getElementById("bio").style.display = "none";
    document.getElementById("btn-login").style.display = "block";
    document.getElementById("btn-register").innerHTML = "إنشاء حساب جديد";
    document.getElementById("btn-back-login").style.display = "none";
}

function register() {
    if (currentPattern.length < 3) { alert("ارسم نمط من 3 نقاط على الأقل"); return; }
    ajaxPost("/api/register", {
        username: document.getElementById("username").value,
        password: document.getElementById("password").value,
        bio: document.getElementById("bio").value,
        pattern: currentPattern.join("")
    }, function(res) {
        if (res.success) { alert("تم التسجيل بنجاح ✅"); showLoginMode(); clearPattern(); }
        else alert(res.error || "فشل التسجيل");
    });
}

function login() {
    if (currentPattern.length < 3) { alert("ارسم النمط أولاً"); return; }
    ajaxPost("/api/login", {
        username: document.getElementById("username").value,
        password: document.getElementById("password").value,
        pattern: currentPattern.join("")
    }, function(res) {
        if (res.success) {
            currentUser = res.user;
            localStorage.setItem("chitchat_user", JSON.stringify(currentUser));
            localStorage.setItem("chitchat_token", res.token);
            startApp();
        } else alert(res.error || "فشل الدخول");
    });
}

function logout() {
    localStorage.removeItem("chitchat_user");
    localStorage.removeItem("chitchat_token");
    location.reload();
}

// ================= PUSH NOTIFICATIONS =================
function enablePushNotifications() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        alert("متصفحك لا يدعم الإشعارات الخلفية");
        return;
    }

    Notification.requestPermission().then(function(permission) {
        if (permission !== "granted") {
            alert("تم رفض الإشعارات");
            return;
        }

        navigator.serviceWorker.register("/sw.js").then(function(reg) {
            // Get VAPID public key from server
            var xhr = new XMLHttpRequest();
            xhr.open("GET", "/api/vapidPublicKey", true);
            xhr.onload = function() {
                var vapidKey = xhr.responseText;
                if (!vapidKey) { alert("مفاتيح الإشعارات غير متوفرة"); return; }

                var convertedKey = urlBase64ToUint8Array(vapidKey);

                reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: convertedKey
                }).then(function(subscription) {
                    // Send subscription to server
                    ajaxPost("/api/subscribe", {
                        subscription: subscription
                    }, function(res) {
                        if (res.success) {
                            alert("🔔 تم تفعيل الإشعارات بنجاح!\nستصلك التنبيهات حتى لو أغلقت المتصفح.");
                        }
                    });
                });
            };
            xhr.send();
        });
    });
}

function urlBase64ToUint8Array(base64String) {
    var padding = "=".repeat((4 - base64String.length % 4) % 4);
    var base64 = (base64String + padding).replace(/\-/g, "+").replace(/_/g, "/");
    var rawData = atob(base64);
    var outputArray = new Uint8Array(rawData.length);
    var i;
    for (i = 0; i < rawData.length; i++) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

// ================= MAIN APP =================
function startApp() {
    document.getElementById("auth-screen").style.display = "none";
    document.getElementById("app-screen").style.display = "block";
    document.getElementById("my-name").innerHTML = currentUser.username;

    socket.emit("join", currentUser.id);

    if (!socketReady) { setupSocketEvents(); socketReady = true; }

    switchTab("friends");
    loadAllUsers();
}

function setupSocketEvents() {
    // Private message
    socket.on("privateMessage", function(data) {
        if (!currentUser) return;
        if (activeTarget && !isGroupChat && (
            (data.senderId === activeTarget.id && data.receiverId === currentUser.id) ||
            (data.senderId === currentUser.id && data.receiverId === activeTarget.id)
        )) {
            appendMsg(data.senderName, data.text, data.senderId === currentUser.id);
        }
        if (data.receiverId === currentUser.id && data.senderId !== currentUser.id) {
            unreadCount++;
            document.title = "(" + unreadCount + ") ChitChat";
            showPopup("💬 " + data.senderName + ": " + data.text);
        }
    });

    // Group message
    socket.on("groupMessage", function(data) {
        if (!currentUser) return;
        if (activeTarget && isGroupChat && data.groupId === activeTarget.id) {
            appendMsg(data.senderName, data.text, data.senderId === currentUser.id);
        }
        if (data.senderId !== currentUser.id) {
            unreadCount++;
            document.title = "(" + unreadCount + ") ChitChat";
            showPopup("👥 " + data.senderName + ": " + data.text);
        }
    });

    socket.on("newFriendRequest", function(data) {
        if (currentUser && data.receiverId === currentUser.id) {
            showPopup("📩 لديك طلب صداقة جديد");
            loadRequests();
        }
    });

    socket.on("friendAccepted", function(data) {
        if (!currentUser) return;
        if (data.user1 === currentUser.id || data.user2 === currentUser.id) {
            showPopup("✅ تمت إضافة صديق جديد");
            loadFriends();
        }
    });
}

// ================= POPUP =================
function showPopup(text) {
    var popup = document.createElement("div");
    popup.innerHTML = text;
    popup.style.cssText = "position:fixed;top:10px;left:10px;right:10px;background:#00a884;color:#111b21;padding:12px;border-radius:8px;z-index:9999;text-align:center;font-weight:bold;font-size:14px;";
    document.body.appendChild(popup);
    setTimeout(function() { try { document.body.removeChild(popup); } catch(e){} }, 3000);
}

window.onfocus = function() { unreadCount = 0; document.title = "ChitChat"; };

// ================= TABS =================
function switchTab(tab) {
    var panels = ["friends", "search", "requests", "groups"];
    var i;
    for (i = 0; i < panels.length; i++) {
        document.getElementById("panel-" + panels[i]).style.display = (panels[i] === tab) ? "block" : "none";
    }
    var tabs = document.getElementsByClassName("tab");
    for (i = 0; i < tabs.length; i++) tabs[i].className = "tab";
    var activeTab = document.getElementById("tab-" + tab);
    if (activeTab) activeTab.className = "tab active";

    if (tab === "friends") loadFriends();
    if (tab === "search") loadAllUsers();
    if (tab === "requests") loadRequests();
    if (tab === "groups") loadGroups();
}

// ================= FRIENDS =================
function loadFriends() {
    if (!currentUser) return;
    ajaxGet("/api/friends/" + currentUser.id, function(friends) {
        var list = document.getElementById("friends-list");
        list.innerHTML = "";
        if (!friends || friends.length === 0) { list.innerHTML = "<div class='row'>لا يوجد أصدقاء بعد</div>"; return; }
        var i;
        for (i = 0; i < friends.length; i++) {
            var f = friends[i];
            var div = document.createElement("div");
            div.className = "item";
            div.setAttribute("data-id", f.id);
            div.setAttribute("data-username", f.username);
            div.setAttribute("data-bio", f.bio || "");
            div.innerHTML = "<b>" + f.username + "</b><div class='bio-text'>" + (f.bio || "") + "</div>";
            div.onclick = function() {
                openPrivateChat({
                    id: this.getAttribute("data-id"),
                    username: this.getAttribute("data-username"),
                    bio: this.getAttribute("data-bio")
                });
            };
            list.appendChild(div);
        }
    });
}

// ================= SEARCH =================
function loadAllUsers() {
    if (!currentUser) return;
    ajaxGet("/api/users", function(users) { cachedUsers = users || []; searchUsers(); });
}

function searchUsers() {
    var input = document.getElementById("search-input");
    var q = input ? input.value.toLowerCase() : "";
    var list = document.getElementById("search-list");
    list.innerHTML = "";
    if (!cachedUsers || cachedUsers.length === 0) { list.innerHTML = "<div class='row'>لا يوجد مستخدمون</div>"; return; }
    var i;
    for (i = 0; i < cachedUsers.length; i++) {
        var u = cachedUsers[i];
        if (u.id === currentUser.id) continue;
        if (u.username.toLowerCase().indexOf(q) !== -1) {
            var row = document.createElement("div");
            row.className = "row";
            row.innerHTML = "<b>" + u.username + "</b><div class='bio-text'>" + (u.bio || "") + "</div><button class='smallbtn'>إضافة صديق</button>";
            (function(uid, btn) { btn.onclick = function() { sendFriendRequest(uid); }; })(u.id, row.getElementsByTagName("button")[0]);
            list.appendChild(row);
        }
    }
}

function sendFriendRequest(receiverId) {
    ajaxPost("/api/friend-request", { receiverId: receiverId }, function(res) {
        if (res.success) alert("تم إرسال الطلب ✅");
        else alert(res.error || "فشل");
    });
}

// ================= REQUESTS =================
function loadRequests() {
    if (!currentUser) return;
    ajaxGet("/api/friend-requests/" + currentUser.id, function(requests) {
        var list = document.getElementById("requests-list");
        list.innerHTML = "";
        if (!requests || requests.length === 0) { list.innerHTML = "<div class='row'>لا توجد طلبات</div>"; return; }
        var i;
        for (i = 0; i < requests.length; i++) {
            var r = requests[i];
            var row = document.createElement("div");
            row.className = "row";
            row.innerHTML = "<b>" + r.username + "</b><div class='bio-text'>" + (r.bio || "") + "</div><button class='smallbtn'>قبول</button> <button class='red-btn'>رفض</button>";
            (function(reqId, ba, br) {
                ba.onclick = function() { ajaxPost("/api/friend-accept", { requestId: reqId }, function() { loadRequests(); loadFriends(); }); };
                br.onclick = function() { ajaxPost("/api/friend-reject", { requestId: reqId }, function() { loadRequests(); }); };
            })(r.id, row.getElementsByTagName("button")[0], row.getElementsByTagName("button")[1]);
            list.appendChild(row);
        }
    });
}

// ================= GROUPS =================
function loadGroups() {
    if (!currentUser) return;
    ajaxGet("/api/groups", function(groups) {
        var list = document.getElementById("groups-list");
        list.innerHTML = "";
        if (!groups || groups.length === 0) { list.innerHTML = "<div class='row'>لا توجد قروبات</div>"; return; }
        var i;
        for (i = 0; i < groups.length; i++) {
            var g = groups[i];
            var div = document.createElement("div");
            div.className = "item";
            div.setAttribute("data-id", g.id);
            div.setAttribute("data-name", g.name);
            div.setAttribute("data-admin", g.admin_id);
            div.setAttribute("data-count", g.member_count || 0);
            div.innerHTML = "<span class='group-badge'>قروب</span><b>" + g.name + "</b><div class='bio-text'>" + (g.member_count || 0) + " عضو</div>";
            div.onclick = function() {
                openGroupChat({
                    id: this.getAttribute("data-id"),
                    name: this.getAttribute("data-name"),
                    admin_id: this.getAttribute("data-admin"),
                    member_count: this.getAttribute("data-count")
                });
            };
            list.appendChild(div);
        }
    });
}

function createGroup() {
    var name = prompt("اسم القروب الجديد:");
    if (!name) return;
    ajaxPost("/api/groups/create", { name: name }, function(res) {
        if (res.success) { alert("تم إنشاء القروب ✅"); loadGroups(); }
        else alert(res.error || "فشل");
    });
}

function addMemberToGroup() {
    if (!activeTarget || !isGroupChat) return;
    var memberName = prompt("اكتب اسم الصديق لإضافته:");
    if (!memberName) return;

    // Find user ID from cached users
    var userId = null;
    var i;
    for (i = 0; i < cachedUsers.length; i++) {
        if (cachedUsers[i].username === memberName) {
            userId = cachedUsers[i].id;
            break;
        }
    }
    if (!userId) { alert("المستخدم غير موجود"); return; }

    ajaxPost("/api/groups/add-member", { groupId: activeTarget.id, userId: userId }, function(res) {
        if (res.success) alert("تمت الإضافة ✅");
        else alert(res.error || "فشل");
    });
}

// ================= CHAT =================
function openPrivateChat(target) {
    activeTarget = target;
    isGroupChat = false;
    document.getElementById("active-title").innerHTML = target.username;
    document.getElementById("active-bio").innerHTML = target.bio || "";
    document.getElementById("btn-add-to-group").style.display = "none";
    document.getElementById("messages-box").innerHTML = "";

    if (window.innerWidth <= 767) {
        document.getElementById("sidebar").style.display = "none";
        document.getElementById("chat-area").style.display = "flex";
    }

    ajaxGet("/api/messages/" + currentUser.id + "/" + target.id, function(messages) {
        if (!messages || messages.length === 0) {
            document.getElementById("messages-box").innerHTML = "<div class='empty-chat'>لا توجد رسائل بعد</div>";
            return;
        }
        var i;
        for (i = 0; i < messages.length; i++) {
            var msg = messages[i];
            var isMe = msg.sender_id === currentUser.id;
            appendMsg(isMe ? currentUser.username : target.username, msg.text, isMe);
        }
    });
}

function openGroupChat(group) {
    activeTarget = group;
    isGroupChat = true;
    document.getElementById("active-title").innerHTML = "👥 " + group.name;
    document.getElementById("active-bio").innerHTML = (group.member_count || 0) + " عضو";
    document.getElementById("btn-add-to-group").style.display = (group.admin_id === currentUser.id) ? "block" : "none";
    document.getElementById("messages-box").innerHTML = "";

    if (window.innerWidth <= 767) {
        document.getElementById("sidebar").style.display = "none";
        document.getElementById("chat-area").style.display = "flex";
    }

    ajaxGet("/api/groups/" + group.id + "/messages", function(messages) {
        if (!messages || messages.length === 0) {
            document.getElementById("messages-box").innerHTML = "<div class='empty-chat'>لا توجد رسائل بعد</div>";
            return;
        }
        var i;
        for (i = 0; i < messages.length; i++) {
            var msg = messages[i];
            var isMe = msg.sender_id === currentUser.id;
            appendMsg(msg.sender_name || "مستخدم", msg.text, isMe);
        }
    });
}

function sendMessage() {
    var input = document.getElementById("msg-input");
    var text = input.value;
    if (!text || !activeTarget) return;

    if (isGroupChat) {
        socket.emit("groupMessage", {
            senderId: currentUser.id,
            senderName: currentUser.username,
            groupId: activeTarget.id,
            text: text
        });
    } else {
        socket.emit("privateMessage", {
            senderId: currentUser.id,
            senderName: currentUser.username,
            receiverId: activeTarget.id,
            text: text
        });
    }
    input.value = "";
}

function appendMsg(sender, text, isMe) {
    var box = document.getElementById("messages-box");
    var empty = box.querySelector(".empty-chat");
    if (empty) box.removeChild(empty);

    var div = document.createElement("div");
    div.className = "msg " + (isMe ? "me" : "other");

    if (isGroupChat && !isMe) {
        div.innerHTML = "<div class='msg-sender'>" + sender + "</div>" + text;
    } else {
        div.innerHTML = text;
    }

    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
}

function addEmoji(char) {
    document.getElementById("msg-input").value += char;
}

function showSidebarMobile() {
    if (window.innerWidth <= 767) {
        document.getElementById("sidebar").style.display = "block";
        document.getElementById("chat-area").style.display = "none";
    }
}

// ================= INIT =================
window.onload = function() {
    initPatternCanvas();

    document.getElementById("btn-login").onclick = login;
    document.getElementById("btn-register").onclick = function() {
        if (!isRegisterMode) showRegisterMode(); else register();
    };
    document.getElementById("btn-back-login").onclick = showLoginMode;
    document.getElementById("btn-clear-pattern").onclick = clearPattern;
    document.getElementById("btn-logout").onclick = logout;
    document.getElementById("btn-send").onclick = sendMessage;
    document.getElementById("btn-back-sidebar").onclick = showSidebarMobile;
    document.getElementById("btn-notify").onclick = enablePushNotifications;
    document.getElementById("btn-create-group").onclick = createGroup;
    document.getElementById("btn-add-to-group").onclick = addMemberToGroup;

    // Tab buttons
    var tabBtns = document.getElementsByClassName("tab");
    var t;
    for (t = 0; t < tabBtns.length; t++) {
        tabBtns[t].onclick = function() { switchTab(this.getAttribute("data-tab")); };
    }

    // Search
    var si = document.getElementById("search-input");
    if (si) si.onkeyup = searchUsers;

    // Emoji
    var eis = document.getElementsByClassName("emoji-item");
    var e;
    for (e = 0; e < eis.length; e++) {
        eis[e].onclick = function() { addEmoji(this.innerHTML); };
    }

    // Enter to send
    var mi = document.getElementById("msg-input");
    if (mi) mi.onkeypress = function(ev) { if (ev.keyCode === 13) sendMessage(); };

    // Auto-login
    var saved = localStorage.getItem("chitchat_user");
    var token = localStorage.getItem("chitchat_token");
    if (saved && token) {
        try { currentUser = JSON.parse(saved); startApp(); }
        catch (ex) { localStorage.removeItem("chitchat_user"); localStorage.removeItem("chitchat_token"); }
    }
};
