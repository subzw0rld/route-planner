import { GoogleGenAI } from '@google/genai';

export interface OdometerExtractionResult {
  distanceKm: number | null;
  avgFuelConsumption: number | null;
  notes: string;
  needsManualConfirmation: boolean;
}

export interface OdometerServiceDeps {
  apiKey: string;
  genAiClient?: Pick<GoogleGenAI, 'models'>;
}

export class OdometerService {
  private readonly apiKey: string;
  private readonly genAiClient?: Pick<GoogleGenAI, 'models'>;

  constructor(deps: OdometerServiceDeps) {
    this.apiKey = deps.apiKey;
    this.genAiClient =
      deps.genAiClient ?? (deps.apiKey ? new GoogleGenAI({ apiKey: deps.apiKey }) : undefined);
  }

  async extractFromImageBuffer(
    buffer: Buffer,
    mimeType: string,
  ): Promise<OdometerExtractionResult> {
    if (!this.genAiClient) {
      return {
        distanceKm: null,
        avgFuelConsumption: null,
        notes: 'GEMINI_API_KEY not configured; enter odometer readings manually.',
        needsManualConfirmation: true,
      };
    }

    try {
      const response = await this.genAiClient.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          {
            inlineData: {
              data: buffer.toString('base64'),
              mimeType,
            },
          },
          {
            text: 'Extract distance covered in km (numeric) and average fuel consumption in km/L (numeric) from this dashboard odometer image. Respond strictly as JSON: {"distanceKm": number | null, "avgFuelConsumption": number | null, "notes": string}.',
          },
        ],
      });

      const rawText = (response.text ?? '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return {
          distanceKm: null,
          avgFuelConsumption: null,
          notes: 'Could not parse odometer values automatically; please enter manually.',
          needsManualConfirmation: true,
        };
      }

      const parsed = JSON.parse(jsonMatch[0]) as {
        distanceKm?: number | null;
        avgFuelConsumption?: number | null;
        notes?: string;
      };

      return {
        distanceKm: typeof parsed.distanceKm === 'number' ? parsed.distanceKm : null,
        avgFuelConsumption:
          typeof parsed.avgFuelConsumption === 'number' ? parsed.avgFuelConsumption : null,
        notes: parsed.notes ?? 'Extracted via Gemini Vision',
        needsManualConfirmation: true,
      };
    } catch {
      return {
        distanceKm: null,
        avgFuelConsumption: null,
        notes: 'Odometer extraction failed; please confirm values manually.',
        needsManualConfirmation: true,
      };
    }
  }
}
