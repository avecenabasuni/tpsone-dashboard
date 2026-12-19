-- Native backend stores local attachment content separately from metadata.
CREATE TABLE project_attachment_bytes (
    attachment_id text PRIMARY KEY REFERENCES project_attachments(id) ON DELETE CASCADE,
    content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 10485760)
);
