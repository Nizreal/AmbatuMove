import { Reveal, useReducedMotionSetting } from "../components/motion";

import { useRef, useState } from "react";
import { router } from "expo-router";
import {
  Pressable,
  Switch,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Button, Notice, Screen, Txt, styles } from "../components/ui";
import { useStore } from "../hooks/store";
import {
  ApiError,
  CoachResponse,
  describeApiError,
  chatWithCoach,
} from "../services/ambatumove";
import { colors, space, type } from "../theme";

type Turn = {
  role: "user" | "assistant";
  content: string;
  safety?: CoachResponse["safety_classification"];
  actions?: string[];
  limitations?: string;
};

function CoachMessage({ content }: { content: string }) {
  return (
    <View style={{ gap: 6 }}>
      {content
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line, index) => {
          const heading = /^#{1,6}\s+/.test(line);
          const body = line
            .replace(/^#{1,6}\s+/, "")
            .replace(/^\s*[-*]\s+/, "• ");
          return (
            <Txt key={index} variant={heading ? "label" : "body"}>
              {body.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g).map((part, i) =>
                part.startsWith("**") && part.endsWith("**") ? (
                  <Text key={i} style={{ fontFamily: type.label.fontFamily }}>
                    {part.slice(2, -2)}
                  </Text>
                ) : (
                  part.startsWith("*") && part.endsWith("*") && part.length > 2 ? (
                    <Text key={i} style={{ fontStyle: "italic" }}>{part.slice(1, -1)}</Text>
                  ) : part
                ),
              )}
            </Txt>
          );
        })}
    </View>
  );
}
export default function Coach() {
  const s = useStore();
  const reduced = useReducedMotionSetting();
  const [message, setMessage] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retryQuestion, setRetryQuestion] = useState("");
  const [medicalConcern, setMedicalConcern] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const sending = useRef(false);
  const suggestions = [
    "Kenapa otot dada kurang terasa saat push-up?",
    "Bagaimana teknik lat pulldown yang benar?",
    "Apa perbedaan hammer curl dan bicep curl?",
    "Berapa lama waktu istirahat antarset?",
  ];
  async function send(questionOverride?: string, retry = false) {
    const question = questionOverride ?? message.trim();
    if (!question || sending.current) return;
    if (question.length > 2000) {
      setError("Pertanyaan maksimal 2.000 karakter.");
      return;
    }
    if (
      /\b(nyeri|sakit|cedera|terkilir|bengkak|mati rasa|pusing|sesak|patah|injur|pain|hurt|ache|discomfort|swollen|numb|fractur|bleed|medical)\b/i.test(
        question,
      )
    ) {
      setMedicalConcern(true);
      setError("");
      setMessage("");
      return;
    }
    if (!consent) {
      setError(
        "Setujui pemrosesan eksternal sebelum meminta jawaban umum dari coach.",
      );
      return;
    }
    setMedicalConcern(false);
    sending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    const priorTurns = retry ? turns.slice(0, -1) : turns;
    if (!retry)
      setTurns((current) => [...current, { role: "user", content: question }]);
    try {
      const response = await s.withAuth((token) =>
        chatWithCoach(
          token,
          question,
          consent,
          priorTurns.slice(-6).map(({ role, content }) => ({ role, content })),
        ),
      );
      setTurns((current) => [
        ...current,
        {
          role: "assistant",
          content: response.answer,
          safety: response.safety_classification,
          actions: response.suggested_actions,
          limitations: response.limitations,
        },
      ]);
      setRetryQuestion("");
    } catch (e) {
      setRetryQuestion(question);
      setError(
        e instanceof ApiError && e.status === 429
          ? "Coach sedang menerima banyak pertanyaan. Tunggu sebentar, lalu coba lagi."
          : describeApiError(e),
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <Screen
      scrollViewRef={scrollRef}
      onContentSizeChange={() =>
        turns.length
          ? scrollRef.current?.scrollToEnd({ animated: !reduced })
          : undefined
      }
      avoidAndroidKeyboard
    >
      <Txt variant="title">
        {turns.length ? "Percakapan latihan" : "Ada yang ingin kamu tanyakan?"}
      </Txt>
      {turns.length > 0 && (
        <Button
          secondary
          title="Percakapan baru"
          disabled={busy}
          onPress={() => {
            setTurns([]);
            setError("");
            setRetryQuestion("");
            setMessage("");
            setMedicalConcern(false);
          }}
        />
      )}
      {turns.length === 0 && (
        <Txt color={colors.muted}>
          Pelajari teknik gerakan, penggunaan alat, dan latihan dengan bantuan
          AI.
        </Txt>
      )}
      <Txt variant="label">Persetujuan pemrosesan AI</Txt>
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: consent }}
        onPress={() => setConsent(!consent)}
        style={{
          minHeight: 52,
          flexDirection: "row",
          alignItems: "center",
          gap: space.md,
        }}
      >
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
        >
          <Switch
            accessible={false}
            tabIndex={-1}
            accessibilityLabel="Izinkan pemrosesan pertanyaan oleh AI eksternal"
            value={consent}
            onValueChange={setConsent}
            thumbColor={colors.surface}
            ios_backgroundColor={colors.outline}
            trackColor={{ false: colors.outline, true: colors.primary }}
          />
        </View>
        <Txt style={{ flex: 1 }} variant="small">
          Saya setuju pertanyaan dikirim ke penyedia AI eksternal untuk
          diproses.
        </Txt>
      </Pressable>
      <Txt variant="caption" color={colors.muted}>
        Edukasi umum. Hindari membagikan data kesehatan pribadi.
      </Txt>
      {medicalConcern && (
        <View style={styles.card}>
          <Txt variant="label">Untuk keluhan kesehatan atau cedera</Txt>
          <Txt>
            Jangan kirim detail medis ke coach AI. Hentikan gerakan yang memicu
            keluhan dan hubungi tenaga profesional bila perlu.
          </Txt>
          <Button
            secondary
            title="Cari bantuan profesional"
            onPress={() => router.push("/medical")}
          />
        </View>
      )}
      {!!error && (
        <Notice error message={`Coach belum dapat menjawab. ${error}`} />
      )}
      {!!error && !!retryQuestion && (
        <Button
          secondary
          title="Coba lagi"
          disabled={busy}
          onPress={() => void send(retryQuestion, true)}
        />
      )}

      {turns.length === 0 ? null : (
        <View style={{ gap: space.md }}>
          {turns.map((turn, index) => (
            <Reveal key={`${turn.role}-${index}`}>
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor:
                      turn.role === "user"
                        ? colors.primarySoft
                        : colors.surface,
                  },
                ]}
              >
                <Txt variant="label">
                  {turn.role === "user" ? "Anda" : "Coach AmbatuMove"}
                </Txt>
                {turn.role === "assistant" ? (
                  <CoachMessage content={turn.content} />
                ) : (
                  <Txt>{turn.content}</Txt>
                )}
                {turn.safety && (
                  <Notice message={`Klasifikasi keselamatan: ${turn.safety}`} />
                )}
                {turn.actions?.map((action, actionIndex) => (
                  <Txt key={`${actionIndex}-${action}`}>• {action}</Txt>
                ))}
                {turn.limitations && (
                  <Txt variant="small" color={colors.muted}>
                    {turn.limitations}
                  </Txt>
                )}
              </View>
            </Reveal>
          ))}
          {busy && (
            <View style={styles.card} accessibilityRole="progressbar">
              <Txt color={colors.muted}>Coach sedang menyiapkan jawaban…</Txt>
            </View>
          )}
        </View>
      )}
      <View style={{ gap: space.sm }}>
          <TextInput
            accessibilityLabel="Pertanyaan tentang latihan"
            value={message}
            onChangeText={setMessage}
            placeholder="Tulis pertanyaan latihan…"
            placeholderTextColor={colors.muted}
            multiline
            maxLength={2000}
            editable={!busy}
            returnKeyType="default"
            style={[
              styles.input,
              { minHeight: 56, maxHeight: 128, textAlignVertical: "top" },
            ]}
          />
          <Button
            title="Kirim pertanyaan"
            busy={busy}
            disabled={!message.trim() || busy}
            onPress={() => void send()}
          />
        </View>
      {turns.length === 0 && (
        <View style={{ gap: space.xs }}>
          <Txt variant="label">Mulai dengan pertanyaan</Txt>
          {suggestions.map((question) => (
            <Button
              key={question}
              secondary
              title={question}
              disabled={busy}
              onPress={() => {
                setMessage(question);
                void send(question);
              }}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}
