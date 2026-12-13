package com.expensetracker;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.web.server.ResponseStatusException;

class MediaTest {
    private final MediaStorageConfig config = new MediaStorageConfig();
    private static final LocalDate DATE = LocalDate.of(2026, 12, 10);

    @Test
    void disabledByDefaultAndMissingCredentialsNeverSelectLocalStorage() {
        var env = new MockEnvironment();
        assertNull(config.mediaStorage(env));
        env.setProperty("MEDIA_UPLOADS_ENABLED", "true");
        assertThrows(IllegalStateException.class, () -> config.mediaStorage(env));
        env.setProperty("MEDIA_STORAGE", "r2");
        assertThrows(IllegalStateException.class, () -> config.mediaStorage(env));
        env.setProperty("MEDIA_STORAGE", "local");
        env.setProperty("MEDIA_LOCAL_SECRET", UUID.randomUUID().toString());
        assertThrows(IllegalStateException.class, () -> config.mediaStorage(env));
        env.setActiveProfiles("media-local");
        assertThrows(IllegalStateException.class, () -> config.mediaStorage(env));
        env.setProperty("server.address", "127.0.0.1");
        assertNotNull(config.mediaStorage(env));
        env.setActiveProfiles("media-local", "prod");
        assertThrows(IllegalStateException.class, () -> config.mediaStorage(env));
        env.setActiveProfiles("media-local");
        env.setProperty("RENDER", "true");
        assertThrows(IllegalStateException.class, () -> config.mediaStorage(env));
    }

    @Test
    void signatureBindsLengthTypeAndCreateOnlyToTheStagingKey() {
        String secret = UUID.randomUUID().toString();
        var env = new MockEnvironment()
            .withProperty("MEDIA_STORAGE", "r2")
            .withProperty("R2_ENDPOINT", "https://" + "a".repeat(32) + ".r2.cloudflarestorage.com/")
            .withProperty("R2_BUCKET", "example-private")
            .withProperty("R2_ACCESS_KEY_ID", "local-fixture")
            .withProperty("R2_SECRET_ACCESS_KEY", secret);
        var storage = config.mediaStorage(env);
        var staging = UUID.randomUUID();
        var id = UUID.randomUUID();
        URI upload = URI.create(storage.upload(staging, "image/jpeg", 42));
        assertEquals("https", upload.getScheme());
        assertEquals("/example-private/staging/" + staging, upload.getPath());
        assertFalse(upload.toString().contains(secret));
        String query = URLDecoder.decode(upload.getRawQuery(), StandardCharsets.UTF_8);
        assertTrue(query.contains("X-Amz-SignedHeaders=content-length;content-type;host;if-none-match"));
        assertTrue(query.contains("X-Amz-Expires=300"));
        assertTrue(query.contains("/auto/s3/aws4_request"));
        for (var variant : MediaStorage.Variant.values()) {
            var read = URI.create(storage.download(id, variant));
            assertEquals("/example-private/private/" + id + "/" + variant, read.getPath());
            assertTrue(read.getQuery().contains("X-Amz-Expires=300"));
            assertFalse(read.toString().contains(secret));
        }
        env.setProperty("R2_ENDPOINT", "https://example.invalid");
        assertThrows(IllegalStateException.class, () -> config.mediaStorage(env));
    }

    @Test
    void rejectsUnknownTypesAndImpossibleSizesBeforeSigning() {
        var id = UUID.randomUUID();
        for (String type : List.of("image/jpeg", "image/png", "image/webp", "image/heic", "image/heif",
                 "video/mp4", "video/quicktime")) {
            long max = type.startsWith("video/") ? 100_000_000 : 15_000_000;
            new MediaService.Upload(id, type, max).validate();
            for (long bytes : new long[]{0, -1, max + 1, Long.MAX_VALUE})
                assertThrows(ResponseStatusException.class, () -> new MediaService.Upload(id, type, bytes).validate());
        }
        for (String type : Arrays.asList("image/gif", "application/xml", "text/plain", "video/avi", null))
            assertThrows(ResponseStatusException.class, () -> new MediaService.Upload(id, type, 1).validate());
        assertThrows(ResponseStatusException.class, () -> new MediaService.Upload(null, "image/jpeg", 1).validate());
    }

    @Test
    void countsPhotosAndVideoSeparatelyAndAllowsTheExactQuota() {
        var photo = new MediaService.Upload(UUID.randomUUID(), "image/jpeg", 123);
        var video = new MediaService.Upload(UUID.randomUUID(), "video/mp4", 123);
        var photos = new MediaService.Usage(100, 6, 0, 6);
        var movies = new MediaService.Usage(100, 5, 1, 6);
        photos.check(video, 223);
        movies.check(photo, 223);
        assertEquals("MEDIA_PHOTOS", assertThrows(ResponseStatusException.class, () -> photos.check(photo, 223)).getReason());
        assertEquals("MEDIA_VIDEOS", assertThrows(ResponseStatusException.class, () -> movies.check(video, 223)).getReason());
        assertEquals("MEDIA_QUOTA", assertThrows(ResponseStatusException.class, () -> movies.check(photo, 222)).getReason());
    }

    @Test
    void refusesUnverifiedWritesButAllowsOwnerDeletionWithUploadsDisabled() {
        var db = mock(JdbcTemplate.class);
        var storage = mock(MediaStorage.class);
        var service = new MediaService(db, Optional.of(storage), 1000L, false);
        var id = UUID.randomUUID();
        when(db.queryForList(anyString(), eq(Boolean.class), eq(17L))).thenReturn(List.of(false));
        assertEquals(403, assertThrows(ResponseStatusException.class,
            () -> service.reserve(17L, DATE, new MediaService.Upload(id, "image/jpeg", 5))).getStatusCode().value());
        assertThrows(ResponseStatusException.class, () -> service.complete(17L, id));
        assertThrows(ResponseStatusException.class, () -> service.order(17L, DATE, List.of(id)));
        when(db.update("DELETE FROM journal_media WHERE user_seq = ? AND id = ?", 17L, id)).thenReturn(1);
        service.remove(17L, id);
        assertEquals(404, assertThrows(ResponseStatusException.class, () -> service.remove(18L, id)).getStatusCode().value());
        verifyNoInteractions(storage);
    }
}
