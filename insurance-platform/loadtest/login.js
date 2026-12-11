// k6 load test: ~500 concurrent visitors hitting the public API and logging in.
//   k6 run -e API=https://your-api.onrender.com -e EMAIL=test@example.com -e PASSWORD='Str0ng#Pass' loadtest/login.js
// Use a TEST account on a TEST deployment. Login is rate-limited per IP, so expect 429s if all virtual users share one address:
// that is the protection working. Run from several machines, or temporarily raise the limits on a staging copy.
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  stages: [{ duration: "1m", target: 100 }, { duration: "3m", target: 500 }, { duration: "1m", target: 0 }],
  thresholds: { http_req_failed: ["rate<0.02"], http_req_duration: ["p(95)<1500"] },
};
const API = __ENV.API;

export default function () {
  const h = http.get(`${API}/health`);
  check(h, { "health 200": (r) => r.status === 200 });
  const c = http.get(`${API}/api/public/content`);
  check(c, { "content 200": (r) => r.status === 200 });
  if (__ENV.EMAIL) {
    const l = http.post(`${API}/api/auth/user-login`, JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }), { headers: { "Content-Type": "application/json" } });
    check(l, { "login ok or limited": (r) => r.status === 200 || r.status === 429 });
  }
  sleep(1 + Math.random() * 2);
}
