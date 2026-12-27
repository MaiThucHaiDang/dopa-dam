//! Local WebSocket for the extension in browsers that cannot start a native messaging host (snaps
//! on Linux). Same messages as pipe.rs, one JSON object per text frame, on 127.0.0.1 only. A peer
//! must belong to the same local user and present the extension's origin.

use crate::nmhost::EXTENSION_ID;
use crate::pipe::handle_message;
use crate::state::Shared;
use futures_util::{SinkExt, StreamExt};
use serde_json::Value;
use std::net::{SocketAddr, SocketAddrV4};
use std::os::unix::fs::MetadataExt;
use std::time::Duration;
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::StatusCode;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{accept_hdr_async_with_config, WebSocketStream};

/// The extension connects to this port (extension/src/background/agent.ts).
pub const DEFAULT_PORT: u16 = 47653;
/// Pause before retrying after an accept error, so a persistent failure cannot busy-loop.
const RETRY_DELAY: Duration = Duration::from_millis(200);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_MESSAGE_BYTES: usize = 256 * 1024;

/// The port from the value of DOPADAM_WS_PORT: `0` disables the server, anything unusable means the default.
fn parse_port(value: Option<&str>) -> Option<u16> {
    match value.and_then(|v| v.parse::<u16>().ok()) {
        Some(0) => None,
        Some(port) => Some(port),
        None => Some(DEFAULT_PORT),
    }
}

fn port() -> Option<u16> {
    parse_port(std::env::var("DOPADAM_WS_PORT").ok().as_deref())
}

pub async fn serve(state: Shared) {
    let Some(port) = port() else { return };
    let listener = match TcpListener::bind(("127.0.0.1", port)).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("DopaDam: cannot listen on 127.0.0.1:{port}: {e}");
            return;
        }
    };
    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                tokio::spawn(handle_client(state.clone(), stream));
            }
            Err(e) => {
                eprintln!("DopaDam: accept failed: {e}");
                tokio::time::sleep(RETRY_DELAY).await;
            }
        }
    }
}

/// The uid owning the client end of a connection, from the text of /proc/net/tcp: the row whose
/// local address is the peer and whose remote address is this server.
fn peer_uid(table: &str, peer: SocketAddrV4, server: SocketAddrV4) -> Option<u32> {
    // The address is printed as the u32 in host byte order, the port as a plain number.
    let hex = |a: SocketAddrV4| format!("{:08X}:{:04X}", u32::from_ne_bytes(a.ip().octets()), a.port());
    let (local, remote) = (hex(peer), hex(server));
    table.lines().find_map(|line| {
        let mut columns = line.split_whitespace().skip(1);
        if columns.next()? != local || columns.next()? != remote {
            return None;
        }
        // Skips st, tx_queue:rx_queue, tr:tm->when and retrnsmt.
        columns.nth(4)?.parse().ok()
    })
}

/// Whether the other end of this connection is a process of the same user as the agent.
fn same_user(stream: &TcpStream) -> bool {
    let (Ok(SocketAddr::V4(peer)), Ok(SocketAddr::V4(server))) = (stream.peer_addr(), stream.local_addr()) else {
        return false;
    };
    let Ok(table) = std::fs::read_to_string("/proc/net/tcp") else { return false };
    let Ok(own) = std::fs::metadata("/proc/self") else { return false };
    peer_uid(&table, peer, server) == Some(own.uid())
}

/// Only the DopaDam extension may connect: web pages can reach 127.0.0.1 too, but cannot forge Origin.
fn allowed(path: &str, origin: Option<&str>) -> bool {
    path == "/dopadam" && origin.and_then(|o| o.strip_prefix("chrome-extension://")) == Some(EXTENSION_ID)
}

// The error type of the callback is fixed by tungstenite.
#[allow(clippy::result_large_err)]
fn check_request(request: &Request, response: Response) -> Result<Response, ErrorResponse> {
    let origin = request.headers().get("origin").and_then(|v| v.to_str().ok());
    if allowed(request.uri().path(), origin) {
        return Ok(response);
    }
    let mut refusal = ErrorResponse::new(None);
    *refusal.status_mut() = StatusCode::FORBIDDEN;
    Err(refusal)
}

/// Peer check and handshake; None when the connection is refused.
async fn accept(stream: TcpStream) -> Option<WebSocketStream<TcpStream>> {
    if !same_user(&stream) {
        return None;
    }
    let config =
        WebSocketConfig::default().max_message_size(Some(MAX_MESSAGE_BYTES)).max_frame_size(Some(MAX_MESSAGE_BYTES));
    let handshake = accept_hdr_async_with_config(stream, check_request, Some(config));
    tokio::time::timeout(HANDSHAKE_TIMEOUT, handshake).await.ok()?.ok()
}

/// The shell companion uses the Unix socket only; a browser must not feed the foreground tracking.
fn is_shell_message(msg: &Value) -> bool {
    matches!(msg.get("type").and_then(Value::as_str), Some("shell_hello" | "focus" | "idle"))
}

async fn handle_client(state: Shared, stream: TcpStream) {
    let Some(socket) = accept(stream).await else { return };
    let (mut write, mut read) = socket.split();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
    let id = state.add_client(tx);
    let writer = tokio::spawn(async move {
        while let Some(text) = rx.recv().await {
            if write.send(Message::text(text)).await.is_err() {
                break;
            }
        }
    });
    // Reading also answers pings and close frames.
    while let Some(Ok(frame)) = read.next().await {
        let Message::Text(text) = frame else { continue };
        let Ok(msg) = serde_json::from_str::<Value>(text.as_str()) else { continue };
        if is_shell_message(&msg) {
            continue;
        }
        if let Some(reply) = handle_message(&state, id, &msg) {
            state.send_to(id, reply.to_string());
        }
    }
    state.remove_client(id);
    writer.abort();
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    use tokio_tungstenite::tungstenite::Error;

    const ORIGIN: &str = "chrome-extension://oaidmfkacjppoliemldjfbpnilmeejid";

    #[test]
    fn the_port_comes_from_the_environment_value() {
        assert_eq!(parse_port(None), Some(DEFAULT_PORT));
        assert_eq!(parse_port(Some("5000")), Some(5000));
        assert_eq!(parse_port(Some("0")), None);
        for bad in ["", "x", "-1", "65536"] {
            assert_eq!(parse_port(Some(bad)), Some(DEFAULT_PORT), "{bad}");
        }
    }

    #[test]
    fn the_peer_uid_is_read_from_the_client_row() {
        let table =
            "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n\
            \x20  0: 0100007F:BA25 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 1 1\n\
            \x20  1: 0100007F:BA25 0100007F:D431 01 00000000:00000000 00:00000000 00000000  1000        0 2 1\n\
            \x20  2: 0100007F:D431 0100007F:BA25 01 00000000:00000000 00:00000000 00000000  1001        0 3 1\n";
        let server: SocketAddrV4 = "127.0.0.1:47653".parse().unwrap();
        let peer: SocketAddrV4 = "127.0.0.1:54321".parse().unwrap();
        // Row 1 is the server's own end of the same connection; row 2 is the client's.
        assert_eq!(peer_uid(table, peer, server), Some(1001));
        assert_eq!(peer_uid(table, "127.0.0.1:54322".parse().unwrap(), server), None);
        assert_eq!(peer_uid(table, peer, "127.0.0.1:47654".parse().unwrap()), None);
        assert_eq!(peer_uid("", peer, server), None);
    }

    #[test]
    fn only_the_extension_on_its_path_is_allowed() {
        assert!(allowed("/dopadam", Some(ORIGIN)));
        assert!(!allowed("/", Some(ORIGIN)));
        assert!(!allowed("/dopadam/x", Some(ORIGIN)));
        assert!(!allowed("/dopadam", None));
        assert!(!allowed("/dopadam", Some("null")));
        assert!(!allowed("/dopadam", Some("https://evil.example")));
        assert!(!allowed("/dopadam", Some("chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")));
        assert!(!allowed("/dopadam", Some(&format!("{ORIGIN}/"))));
        assert!(!allowed("/dopadam", Some(&format!("{ORIGIN}.evil.example"))));
    }

    #[test]
    fn shell_messages_are_not_taken_from_a_browser() {
        for kind in ["shell_hello", "focus", "idle"] {
            assert!(is_shell_message(&serde_json::json!({ "type": kind })), "{kind}");
        }
        assert!(!is_shell_message(&serde_json::json!({"type": "hello"})));
    }

    /// Connects a client with this origin to `accept` on an ephemeral port; returns both outcomes.
    async fn handshake(origin: &str) -> (bool, Result<(), Error>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move { accept(listener.accept().await.unwrap().0).await.is_some() });
        let mut request = format!("ws://{address}/dopadam").into_client_request().unwrap();
        request.headers_mut().insert("Origin", origin.parse().unwrap());
        let stream = TcpStream::connect(address).await.unwrap();
        let client = tokio_tungstenite::client_async(request, stream).await.map(|_| ());
        (server.await.unwrap(), client)
    }

    #[tokio::test]
    async fn the_handshake_accepts_the_extension_and_refuses_a_web_page() {
        let (accepted, client) = handshake(ORIGIN).await;
        assert!(accepted);
        assert!(client.is_ok(), "{client:?}");
        let (accepted, client) = handshake("https://evil.example").await;
        assert!(!accepted);
        match client {
            Err(Error::Http(response)) => assert_eq!(response.status(), StatusCode::FORBIDDEN),
            other => panic!("expected 403, got {other:?}"),
        }
    }
}
