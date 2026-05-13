// ChitChat Pro - Service Worker for Push Notifications

self.addEventListener("push", function(event) {
    var data = {};
    try {
        data = event.data.json();
    } catch (e) {
        data = {
            title: "ChitChat",
            body: "لديك رسالة جديدة",
            icon: "https://cdn-icons-png.flaticon.com/512/134/134914.png"
        };
    }

    var options = {
        body: data.body || "رسالة جديدة",
        icon: data.icon || "https://cdn-icons-png.flaticon.com/512/134/134914.png",
        badge: "https://cdn-icons-png.flaticon.com/512/134/134914.png",
        vibrate: [200, 100, 200, 100, 200],
        data: { url: "/" },
        actions: [
            { action: "open", title: "فتح المحادثة" }
        ]
    };

    event.waitUntil(
        self.registration.showNotification(data.title || "ChitChat 💬", options)
    );
});

self.addEventListener("notificationclick", function(event) {
    event.notification.close();

    event.waitUntil(
        clients.matchAll({ type: "window" }).then(function(windowClients) {
            var i;
            for (i = 0; i < windowClients.length; i++) {
                if (windowClients[i].url.indexOf("/") !== -1) {
                    return windowClients[i].focus();
                }
            }
            return clients.openWindow("/");
        })
    );
});
