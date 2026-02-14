import { NextRequest, NextResponse } from 'next/server';
import { getToken } from '@/lib/auth';
import { getKamanClient, isMockMode } from '@/lib/kaman';

export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
   console.log("===============token================");
   console.log(token);
   
   console.log("===============token================");

   
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { message, sessionId, expertId } = await request.json();
 console.log("===============message sessionId expertId================");
   console.log(message,sessionId,expertId);
   
   console.log("===============message sessionId expertId================");
    if (!message) {
      return NextResponse.json({ error: 'Message is required' }, { status: 400 });
    }

    // Mock mode - simulate chat response
    if (isMockMode()) {
      const encoder = new TextEncoder();
      const mockResponse = getMockChatResponse(message);

      const stream = new ReadableStream({
        async start(controller) {
          // Simulate streaming
          const words = mockResponse.split(' ');

          for (const word of words) {
            await new Promise((resolve) => setTimeout(resolve, 30));
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ content: word + ' ' })}\n\n`)
            );
          }

          controller.close();
        },
      });

      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        },
      });
    }

    // Real Kaman chat API
    const kaman = getKamanClient(token);
    const encoder = new TextEncoder();

    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const msg of kaman.chat.sendMessage({
            sessionId: sessionId || `chat-${Date.now()}`,
            expertId: expertId || 'default',
            input: { type: 'text', text: message },
          })) {
            if (msg.content) {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ content: msg.content })}\n\n`)
              );
            }

            if (msg.thought) {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ thought: msg.thought })}\n\n`)
              );
            }

            if (msg.tool) {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ tool: msg.tool })}\n\n`)
              );
            }
          }

          controller.close();
        } catch (error) {
          console.error('Chat stream error:', error);
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ error: 'Stream error occurred' })}\n\n`
            )
          );
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    console.error('Chat error:', error);
    return NextResponse.json(
      { error: 'Failed to process chat message' },
      { status: 500 }
    );
  }
}

function getMockChatResponse(message: string): string {
  const messageLower = message.toLowerCase();

  if (messageLower.includes('hello') || messageLower.includes('hi')) {
    return 'Hello! I\'m your ShipGPT assistant. I can help you with vessel management, document queries, compliance tracking, and fleet operations. What would you like to know?';
  }

  if (messageLower.includes('fleet') || messageLower.includes('vessel')) {
    return 'Your fleet currently has 5 vessels: 2 are underway, 2 are moored, and 1 is anchored. All vessels are reporting normal operations. Would you like more details about a specific vessel?';
  }

  if (messageLower.includes('alert') || messageLower.includes('warning')) {
    return 'There are 3 active alerts requiring your attention: 1 critical alert for an expired classification certificate, and 2 medium alerts for upcoming certificate renewals. I recommend addressing the critical alert first.';
  }

  if (messageLower.includes('compliance') || messageLower.includes('certificate')) {
    return 'Your overall fleet compliance score is 87%. One vessel has an expired certificate that needs immediate attention, and another has a certificate expiring in 25 days. Would you like me to provide more details?';
  }

  return 'I can help you with various maritime operations including vessel tracking, document management, compliance monitoring, and fleet analytics. Please let me know what specific information you need.';
}
