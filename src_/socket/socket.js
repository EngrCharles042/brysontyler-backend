const jwt = require("jsonwebtoken");

let io;

const onlineUsers = new Map();

/*
onlineUsers

{
userId -> socketId
}
*/

function initializeSocket(server) {
    const { Server } = require("socket.io");

    io = new Server(server, {
        cors: {
            origin: "*",
            credentials: true,
        },
    });

    io.use((socket, next) => {
        try {
            const token = socket.handshake.auth.token;

            if (!token)
                return next(new Error("Unauthorized"));

            const decoded = jwt.verify(
                token,
                process.env.JWT_SECRET
            );

            socket.userId = decoded.id;

            next();
        } catch (err) {
            next(new Error("Unauthorized"));
        }
    });

    io.on("connection", (socket) => {

        console.log(
            "Socket Connected:",
            socket.userId
        );

        onlineUsers.set(
            socket.userId,
            socket.id
        );

        io.emit(
            "online-users",
            Array.from(onlineUsers.keys())
        );

        registerLiveRoomHandlers(socket);

        socket.on("disconnect", () => {

            onlineUsers.delete(socket.userId);

            io.emit(
                "online-users",
                Array.from(onlineUsers.keys())
            );

            console.log(
                "Disconnected:",
                socket.userId
            );
        });
    });
}

const LIVE_ROOM_PREFIX = "live:";
const liveRoomMembers = new Map();

function roomKey(sessionId) {
    return `${LIVE_ROOM_PREFIX}${sessionId}`;
}

function broadcastViewers(sessionId) {
    if (!io) return;

    const members = liveRoomMembers.get(sessionId) || new Map();
    const viewers = Array.from(members.values());

    io.to(roomKey(sessionId)).emit("viewers:update", viewers);

    io.to(roomKey(sessionId)).emit("viewers:count", viewers.length);
}

function registerLiveRoomHandlers(socket) {

    const joinedRooms = new Set();

    const join = ({ sessionId, user }) => {
        if (!sessionId) return;

        socket.join(roomKey(sessionId));
        joinedRooms.add(sessionId);

        if (!liveRoomMembers.has(sessionId)) {
            liveRoomMembers.set(sessionId, new Map());
        }

        liveRoomMembers.get(sessionId).set(socket.userId, {
            userId: socket.userId,
            name: user?.name || "Guest",
            avatar: user?.avatar || "",
            role: user?.role || "fan",
        });

        broadcastViewers(sessionId);
    };

    const leave = ({ sessionId }) => {
        if (!sessionId) return;

        socket.leave(roomKey(sessionId));
        joinedRooms.delete(sessionId);

        const members = liveRoomMembers.get(sessionId);

        if (members) {
            members.delete(socket.userId);

            if (members.size === 0) {
                liveRoomMembers.delete(sessionId);
            }
        }

        broadcastViewers(sessionId);
    };

    socket.on("live:join", join);
    socket.on("creator:join", join);

    socket.on("live:leave", leave);
    socket.on("creator:leave", leave);

    socket.on("live:chat", ({ sessionId, message, user }) => {
        if (!sessionId || !message?.trim()) return;

        io.to(roomKey(sessionId)).emit("chat:new", {
            id: `${Date.now()}-${socket.userId}`,
            sessionId,
            userId: socket.userId,
            user: {
                name: user?.name || "Anonymous",
                avatar: user?.avatar || "",
                role: user?.role || "fan",
            },
            text: message.trim(),
            createdAt: new Date().toISOString(),
        });
    });

    socket.on("live:tip", ({ sessionId, tip }) => {
        if (!sessionId || !tip) return;

        io.to(roomKey(sessionId)).emit("tips:new", {
            ...tip,
            createdAt: new Date().toISOString(),
        });
    });

    socket.on("disconnect", () => {
        for (const sessionId of joinedRooms) {
            const members = liveRoomMembers.get(sessionId);

            if (members) {
                members.delete(socket.userId);

                if (members.size === 0) {
                    liveRoomMembers.delete(sessionId);
                }
            }

            broadcastViewers(sessionId);
        }
    });
}

function getIO() {
    return io;
}

function getUserSocket(userId) {
    return onlineUsers.get(userId.toString());
}
function emitToUser(userId, event, payload) {

    const socketId = getUserSocket(userId);

    if (!socketId) return;

    io.to(socketId).emit(event, payload);

}

module.exports = {
    initializeSocket,
    getIO,
    getUserSocket,
    emitToUser,
};

