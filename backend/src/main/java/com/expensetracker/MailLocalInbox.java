package com.expensetracker;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import tools.jackson.databind.ObjectMapper;

/**
 * An opt-in, loopback-only development mailbox. No public HTTP route, provider calls or log output.
 * Use an isolated 0700 directory for synthetic recipients, never src, public, or persistent volumes.
 */
final class MailLocalInbox {
    private final Path directory;
    private final ObjectMapper json;

    MailLocalInbox(String location, ObjectMapper json) throws IOException {
        this.json = json;
        Path target = Path.of(location).normalize();
        if (!target.isAbsolute() || target.getParent() == null || Files.isSymbolicLink(target))
            throw new IllegalArgumentException("MAIL_LOCAL_DIR requires a private temporary directory");
        Path parent = target.getParent().toRealPath();
        if (!parent.startsWith(Path.of(System.getProperty("java.io.tmpdir")).toRealPath())
            && !parent.startsWith(Path.of("/tmp").toRealPath()))
            throw new IllegalArgumentException("MAIL_LOCAL_DIR must be under a temporary directory");
        var permissions = PosixFilePermissions.fromString("rwx------");
        if (!Files.exists(target, LinkOption.NOFOLLOW_LINKS))
            Files.createDirectory(target, PosixFilePermissions.asFileAttribute(permissions));
        if (!Files.isDirectory(target, LinkOption.NOFOLLOW_LINKS)
            || !Files.getPosixFilePermissions(target, LinkOption.NOFOLLOW_LINKS).equals(permissions)
            || !Files.getOwner(target, LinkOption.NOFOLLOW_LINKS).getName().equals(System.getProperty("user.name")))
            throw new IllegalArgumentException("MAIL_LOCAL_DIR must be owned by the server user with permissions 0700");
        this.directory = target.toRealPath();
    }

    static boolean syntheticAddress(String address) {
        String domain = address.substring(address.lastIndexOf('@') + 1);
        return Set.of("example.com", "example.org", "example.net").contains(domain)
            || domain.endsWith(".test") || domain.endsWith(".invalid");
    }

    UUID send(UUID id, String to, MailTemplate.Message mail) throws IOException {
        if (!syntheticAddress(to)) throw new IllegalStateException("Only synthetic mailboxes are accepted");
        Path file = directory.resolve("et-mail-" + id + ".json");
        Path temp = Files.createTempFile(directory, "et-mail-", ".tmp",
            PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        try {
            Files.write(temp, json.writeValueAsBytes(Map.of(
                "to", to, "subject", mail.subject(), "text", mail.text(), "html", mail.html(), "id", id)));
            Files.move(temp, file);
        } finally {
            Files.deleteIfExists(temp);
        }
        return id;
    }

    void purge() throws IOException {
        Instant cutoff = Instant.now().minus(1, ChronoUnit.HOURS);
        try (var files = Files.newDirectoryStream(directory, "et-mail-*.json")) {
            for (Path file : files) {
                if (file.getFileName().toString().matches("et-mail-[a-f0-9-]{36}\\.json")
                    && Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)
                    && Files.getLastModifiedTime(file, LinkOption.NOFOLLOW_LINKS).toInstant().isBefore(cutoff))
                    Files.deleteIfExists(file);
            }
        }
    }
}
