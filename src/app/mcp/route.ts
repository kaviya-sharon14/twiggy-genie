import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createTwiggyMcpServer } from "@/mcp/server";
import { authenticateBearerToken } from "@/server/auth";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

function unauthorizedResponse() {
  return new Response(
    JSON.stringify({
      error: "UNAUTHORIZED",
      message: "Missing or invalid Authorization: Bearer <token> header.",
    }),
    {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "WWW-Authenticate": 'Bearer realm="twiggy-genie-mcp"',
      },
    }
  );
}

async function handleMcpRequest(req: Request): Promise<Response> {
  const auth = await authenticateBearerToken(req);
  if (!auth) {
    return unauthorizedResponse();
  }

  try {
    const admin = createAdminSupabase();
    const server = createTwiggyMcpServer(admin, auth.userId);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    await server.connect(transport);
    const response = await transport.handleRequest(req);
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : "MCP internal error";
    return new Response(JSON.stringify({ error: "INTERNAL_ERROR", message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}

export async function POST(req: Request) {
  return handleMcpRequest(req);
}

export async function GET(req: Request) {
  return handleMcpRequest(req);
}

export async function DELETE(req: Request) {
  return handleMcpRequest(req);
}
