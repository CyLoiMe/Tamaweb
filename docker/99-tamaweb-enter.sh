#!/bin/sh
set -eu

HTTP_CONF="/var/run/tamaweb-enter-http.conf"
SERVER_CONF="/var/run/tamaweb-enter-server.conf"

TOKEN="${ENTER_TOKEN:-}"
TTL_DAYS="${ENTER_TTL_DAYS:-30}"

# Validate TTL_DAYS as a positive integer; fallback to 30 if invalid.
case "$TTL_DAYS" in
    ''|*[!0-9]*)
        echo "[tamaweb-enter] Invalid ENTER_TTL_DAYS='$TTL_DAYS', fallback to 30 days." >&2
        TTL_DAYS=30
        ;;
esac
if [ "$TTL_DAYS" -le 0 ] 2>/dev/null; then
    TTL_DAYS=30
fi
TTL_SECONDS=$((TTL_DAYS * 86400))

if [ -z "$TOKEN" ]; then
    cat <<'EOF' > "$HTTP_CONF"
# __enter protection disabled (ENTER_TOKEN is empty)
EOF
    cat <<'EOF' > "$SERVER_CONF"
# __enter protection disabled (ENTER_TOKEN is empty)
EOF
    echo "[tamaweb-enter] Disabled (open access)."
    exit 0
fi

# Escape backslash and double-quotes for Nginx quoted string literals.
ESCAPED_TOKEN=$(printf '%s' "$TOKEN" | sed 's/\\/\\\\/g; s/"/\\"/g')
# Derive deterministic cookie token so raw ENTER_TOKEN is never stored in browser cookies.
COOKIE_HASH=$(printf 'tamaweb-enter-v1:%s' "$TOKEN" | sha256sum | awk '{print $1}')

cat <<EOF > "$HTTP_CONF"
map "\$https:\$http_x_forwarded_proto" \$tamaweb_enter_cookie {
    ~https|on "tamaweb_enter=${COOKIE_HASH}; Path=/; Max-Age=${TTL_SECONDS}; HttpOnly; SameSite=Lax; Secure";
    default   "tamaweb_enter=${COOKIE_HASH}; Path=/; Max-Age=${TTL_SECONDS}; HttpOnly; SameSite=Lax";
}

map "tok:\$arg___enter" \$tamaweb_arg_ok {
    default 0;
    "tok:${ESCAPED_TOKEN}" 1;
}

map "ck:\$cookie_tamaweb_enter" \$tamaweb_cookie_ok {
    default 0;
    "ck:${COOKIE_HASH}" 1;
}

map \$request_uri \$tamaweb_clean_url {
    ~^([^?]*)\?__enter=[^&]*$         \$1;
    ~^([^?]*)\?__enter=[^&]*&(.*)$     \$1?\$2;
    ~^([^?]*\?.*)&__enter=[^&]*(.*)$   \$1\$2;
    default                            \$uri;
}

map "\$tamaweb_arg_ok:\$tamaweb_cookie_ok:\$uri" \$tamaweb_response_cookie {
    ~^1:               \$tamaweb_enter_cookie;
    "0:1:/"            \$tamaweb_enter_cookie;
    "0:1:/index.html"  \$tamaweb_enter_cookie;
    default            "";
}

map "\$tamaweb_arg_ok:\$tamaweb_cookie_ok:\$uri" \$tamaweb_gate_deny {
    ~^1:             0;
    ~^0:1:           0;
    "0:0:/healthz"   0;
    default          1;
}
EOF

cat <<'EOF' > "$SERVER_CONF"
absolute_redirect off;
add_header Set-Cookie $tamaweb_response_cookie always;

error_page 403 @tamaweb_enter_denied;

if ($tamaweb_arg_ok = "1") {
    return 302 $tamaweb_clean_url;
}
if ($tamaweb_gate_deny = "1") {
    return 403;
}
EOF

echo "[tamaweb-enter] Enabled (cookie TTL: ${TTL_DAYS} days / ${TTL_SECONDS}s)."
