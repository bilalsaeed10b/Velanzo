-- pg_net temporarily stores outbound headers. Restrict queue inspection to backend roles.
revoke select on net.http_request_queue from public,anon,authenticated;
