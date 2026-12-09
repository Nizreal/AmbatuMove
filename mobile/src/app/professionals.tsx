import { useEffect, useState } from "react";
import { View } from "react-native";

import { Button, Chips, Notice, Screen, Txt, styles } from "../components/ui";
import {
  availableSlots,
  listProfessionals,
  Professional,
} from "../services/ambatufit";
import { colors } from "../theme";

const names: Record<string, string> = {
  doctor: "Dokter",
  dietitian: "Ahli gizi",
};
function clock(d: Date) {
  return (
    String(d.getHours()).padStart(2, "0") +
    ":" +
    String(d.getMinutes()).padStart(2, "0")
  );
}
function Schedule({ doctor }: { doctor: Professional }) {
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const [slots, setSlots] = useState<Awaited<
    ReturnType<typeof availableSlots>
  > | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void availableSlots(doctor.id, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setSlots(value);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [doctor.id, attempt]);
  return (
    <View style={styles.formSection}>
      <Txt variant="heading">{doctor.display_name}</Txt>
      <Txt variant="label">{names[doctor.specialty] ?? doctor.specialty}</Txt>
      <Txt>{doctor.description}</Txt>
      <Txt variant="heading">Jadwal konsultasi</Txt>
      {error ? (
        <Button
          secondary
          title="Coba muat jadwal lagi"
          onPress={() => {
            setError("");
            retry((n) => n + 1);
          }}
        />
      ) : slots === null ? (
        <Notice message="Memuat jadwal dari AmbatuFit…" />
      ) : slots.length ? (
        <>
          <Txt variant="small">
            Zona waktu: {Intl.DateTimeFormat().resolvedOptions().timeZone}
          </Txt>
          {Array.from(
            new Set(
              slots.map((slot) => new Date(slot.starts_at).toDateString()),
            ),
          ).map((day) => (
            <View key={day} style={{ gap: 8 }}>
              <Txt variant="label">
                {new Date(day).toLocaleDateString("id-ID", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </Txt>
              <View style={styles.wrap}>
                {slots
                  .filter(
                    (slot) => new Date(slot.starts_at).toDateString() === day,
                  )
                  .map((slot) => {
                    const start = new Date(slot.starts_at),
                      end = new Date(slot.ends_at);
                    const days =
                      (Date.UTC(
                        end.getFullYear(),
                        end.getMonth(),
                        end.getDate(),
                      ) -
                        Date.UTC(
                          start.getFullYear(),
                          start.getMonth(),
                          start.getDate(),
                        )) /
                      86400000;
                    return (
                      <View
                        key={slot.starts_at}
                        style={{
                          padding: 8,
                          backgroundColor: colors.primarySoft,
                          borderRadius: 8,
                        }}
                      >
                        <Txt variant="small">
                          {clock(start)}–{clock(end)}
                          {days > 0 ? " (+" + days + " hari)" : ""}
                        </Txt>
                      </View>
                    );
                  })}
              </View>
            </View>
          ))}
        </>
      ) : (
        <Notice message="Belum ada jadwal konsultasi yang tersedia." />
      )}
      {error ? <Notice error message={error} /> : null}
      <Txt variant="small">
        Untuk melakukan pemesanan konsultasi, silakan gunakan aplikasi
        AmbatuFit.
      </Txt>
    </View>
  );
}
export default function Professionals() {
  const [attempt, retry] = useState(0);
  const [items, setItems] = useState<Professional[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("doctor");
  const [selected, select] = useState<Professional | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void listProfessionals(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setItems(list);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => {
      controller.abort();
    };
  }, [attempt]);
  const visible = items?.filter((p) => p.specialty === filter);
  const specialties = Array.from(
    new Set([...Object.keys(names), ...(items ?? []).map((p) => p.specialty)]),
  );
  return (
    <Screen>
      {selected ? (
        <>
          <Schedule key={selected.id} doctor={selected} />
          <Button
            secondary
            title="Kembali ke daftar"
            onPress={() => select(null)}
          />
        </>
      ) : (
        <>
          <Txt variant="title">Tenaga profesional</Txt>
          <Txt color={colors.muted}>
            Pilih tenaga profesional untuk melihat profil dan jadwal konsultasi
            di AmbatuFit.
          </Txt>
          <Chips
            values={specialties}
            selected={filter}
            names={names}
            onSelect={setFilter}
          />
          {error ? (
            <>
              <Notice error message={error} />
              <Button
                secondary
                title="Coba lagi"
                onPress={() => {
                  setError("");
                  retry((n) => n + 1);
                }}
              />
              <Txt variant="small">
                Untuk melakukan pemesanan konsultasi, silakan gunakan aplikasi
                AmbatuFit.
              </Txt>
            </>
          ) : !visible ? (
            <Notice message="Memuat direktori AmbatuFit…" />
          ) : visible.length ? (
            visible.map((p) => (
              <Button
                key={p.id}
                secondary
                title={
                  p.display_name + " · " + (names[p.specialty] ?? p.specialty)
                }
                onPress={() => select(p)}
              />
            ))
          ) : (
            <Notice message="Belum ada tenaga profesional aktif untuk pilihan ini." />
          )}
        </>
      )}
    </Screen>
  );
}
