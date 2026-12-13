package com.expensetracker;

import java.util.UUID;

/** A capability for a single object. The HTTP API never proxies binary content. */
interface MediaStorage {
    String id();
    String upload(UUID stagingId, String type, long bytes);
    String download(UUID objectId, Variant variant);

    enum Variant { view, thumb, source }
}
