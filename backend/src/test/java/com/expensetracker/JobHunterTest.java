package com.expensetracker;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.messages.Message;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

class JobHunterTest {
    private final ObjectMapper json = new ObjectMapper();
    private static final String BATCH = """
        {"schema_version":"1.0.0","run_id":"r1","searched_at":"2026-12-12T00:19:42+11:00",
        "timezone":"Australia/Melbourne","source_runs":[{"platform":"SEEK","status":"partial"}],
        "applications":[],"events":[],"jobs":[]}
        """;
    private static final String JOB = """
        {"title":"QA","track":"it","job_id":"A","listing_status":"active",
        "sources":[{"url":"https://example.org/qa?utm_source=search","platform":"Example"}],
        "description":"Test SQL reporting across databases.",
        "location":{"state":"VIC","city":"Melbourne"},
        "visa":{"subclass":"417","eligibility":"eligible","requirement_text":"417 welcome",
          "evidence_url":"https://example.org/qa"},
        "salary":{"currency":"AUD","period":"hour","min":34.15,"max":38,"super_included":false},
        "fit":{"components":{"visa":25,"pay":18,"skills":23,"career":14,"location":13}}}
        """;

    private ObjectNode batch(String job) {
        ObjectNode root = (ObjectNode) json.readTree(BATCH);
        root.putArray("jobs").add(json.readTree(job));
        return root;
    }

    private JobProfile profile(int minimum,String mode) {
        var track = new JobProfile.Track(true,"QA","SQL",minimum,"hour",mode,null,"any","","");
        return new JobProfile("both",List.of("Melbourne"),"prefer","",null,null,"417","","",
            null,"any","","",track,track);
    }

    @Test void endpointsRejectNonAdminsBeforeDataAccess() {
        var db = mock(JdbcTemplate.class);
        var ai = mock(JobAi.class);
        var api = new JobHunterController(db,json,ai);
        var user = new UsernamePasswordAuthenticationToken(5L,null,List.of());
        assertEquals(HttpStatus.FORBIDDEN,assertThrows(ResponseStatusException.class,()->api.dashboard(user)).getStatusCode());
        assertThrows(ResponseStatusException.class,()->api.ingest(user,null,false));
        assertThrows(ResponseStatusException.class,()->api.save(user,null));
        assertThrows(ResponseStatusException.class,()->api.preview(user,null));
        assertThrows(ResponseStatusException.class,()->api.analyze(user,1L));
        verifyNoInteractions(db,ai);
    }

    @Test void emptyPartialRunIsNotNoResults() {
        var result = JobBatch.read(json.readTree(BATCH));
        assertTrue(result.partial());
        assertTrue(result.listings().isEmpty());
    }

    @Test void validatesBeforeConvertingAndNormalizesUrls() {
        var raw = batch(JOB);
        var row = JobBatch.read(raw).listings().getFirst();
        assertEquals(3415,row.data().path("salary").path("min_cents").asInt());
        assertTrue(row.identities().contains("url:example.org/qa?"));
        assertEquals(34.15,raw.path("jobs").path(0).path("salary").path("min").asDouble());
        assertThrows(ResponseStatusException.class,()-> JobBatch.read(batch(JOB.replace("34.15","34.151"))));
        assertThrows(ResponseStatusException.class,()-> JobBatch.read(batch(JOB.replace("https:","javascript:"))));
        assertThrows(ResponseStatusException.class,()-> JobBatch.read(raw.put("schema_version","2")));
    }

    @Test void missingVisaCannotBePrioritized() {
        var data = JobBatch.read(batch(JOB)).listings().getFirst().data();
        var p = profile(3200,"must");
        p.validate();
        assertEquals("top",JobFit.evaluate(data,p,null).priority());
        assertEquals("excluded",JobFit.evaluate(data,profile(3900,"must"),null).priority());
        assertNotEquals("excluded",JobFit.evaluate(data,profile(3900,"prefer"),null).priority());
        assertEquals("verify",JobFit.evaluate(data,profile(3600,"must"),null).priority());
        ((ObjectNode)data.path("visa")).put("eligibility","ineligible");
        assertEquals("excluded",JobFit.evaluate(data,p,null).priority());
        data.remove("visa");
        data.remove("salary");
        var fit = JobFit.evaluate(data,p,null);
        assertEquals(55,fit.coverage());
        assertEquals(91,fit.score());
        assertEquals("verify",fit.priority());
        data.remove("fit");
        assertNull(JobFit.evaluate(data,p,null).score());
    }

    @Test void modelIsOptInAndOutputMustQuoteTheActualInput() {
        var disabled = new JobAi(mock(JdbcTemplate.class),json,mock(PlatformTransactionManager.class),"","model",10);
        assertFalse(disabled.enabled());
        var p = profile(3200,"must");
        var input = JobAi.input(p,json.readTree(JOB));
        var model = mock(ChatModel.class);
        String output = """
            {"skills":22,"match":"SQL 符合","gap":"需確認測試工具","question":"Which tools?",
            "cv":"強調報表經驗","evidence":"Test SQL reporting across databases."}
            """;
        when(model.call(any(Message[].class))).thenReturn(output,output.replace("SQL reporting","C# programming"),
            output.replace("22","60"));
        assertEquals(22,JobAi.run(model,input,json).skills());
        assertThrows(IllegalArgumentException.class,()->JobAi.run(model,input,json));
        assertThrows(IllegalArgumentException.class,()->JobAi.run(model,input,json));
    }

    @Test void springAiSendsAChatRequestToLocalStub() throws Exception {
        var server = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1",0),0);
        var requestPath = new java.util.concurrent.atomic.AtomicReference<String>();
        server.createContext("/", exchange -> {
            requestPath.set(exchange.getRequestURI().getPath());
            var response = json.createObjectNode().put("id","chatcmpl-test").put("object","chat.completion")
                .put("created",1).put("model","test");
            var choice = response.putArray("choices").addObject().put("index",0).put("finish_reason","stop");
            choice.putObject("message").put("role","assistant").put("content",
                json.writeValueAsString(new JobAi.Review(22,"SQL 相符","測試工具","Which tools?",
                    "強調報表經驗","Test SQL reporting across databases.")));
            byte[] bytes = json.writeValueAsBytes(response);
            exchange.getResponseHeaders().add("Content-Type","application/json");
            exchange.sendResponseHeaders(200,bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        try {
            var model = JobAi.createModel("local-test","test","http://127.0.0.1:" + server.getAddress().getPort());
            var review = JobAi.run(model,JobAi.input(profile(3200,"must"),json.readTree(JOB)),json);
            assertEquals(22,review.skills());
            assertEquals("/v1/chat/completions",requestPath.get());
        } finally {
            server.stop(0);
        }
    }
}
