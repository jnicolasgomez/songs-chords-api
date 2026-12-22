import type { EmailLocale } from "./types.ts";

export interface EmailCopy {
  footer: {
    productUpdatesReason: string;
    activityReason: string;
    transactionalReason: string;
    managePreferences: string;
    unsubscribe: string;
  };
  welcome: {
    subject: string;
    preheader: string;
    greetingNamed: (name: string) => string;
    greetingGeneric: string;
    intro: string;
    bullets: string[];
    cta: string;
  };
  activity: {
    songSharedSubject: (actor: string, title: string) => string;
    songSharedBody: (actor: string, title: string) => string;
    songSharedCta: string;
    setlistSharedSubject: (actor: string, title: string) => string;
    setlistSharedBody: (actor: string, title: string) => string;
    setlistSharedCta: string;
    bandAddedSubject: (bandName: string) => string;
    bandAddedBody: (bandName: string, actor?: string) => string;
    bandAddedCta: string;
  };
}

export const EMAIL_STRINGS: Record<EmailLocale, EmailCopy> = {
  en: {
    footer: {
      productUpdatesReason:
        "You received this email because you subscribed to Bandmate product updates.",
      activityReason:
        "You received this email because activity notifications are enabled on your Bandmate account.",
      transactionalReason:
        "You received this email because you have a Bandmate account.",
      managePreferences: "Email preferences",
      unsubscribe: "Unsubscribe",
    },
    welcome: {
      subject: "Welcome to Bandmate!",
      preheader: "Your chords, setlists, and band — ready for rehearsal and stage.",
      greetingNamed: (name: string) => `Hi ${name}, welcome to Bandmate!`,
      greetingGeneric: "Welcome to Bandmate!",
      intro:
        "Your account is ready. Here is what you can do right away to get ready for your next rehearsal or gig:",
      bullets: [
        "Create or import chord sheets — transpose keys in one tap, including Nashville Numbers.",
        "Build setlists and share them with your bandmates so everyone stays on the same page.",
        "Turn on autoscroll and the visual metronome for hands-free performance mode on stage.",
      ],
      cta: "Open Bandmate",
    },
    activity: {
      songSharedSubject: (actor, title) => `${actor} shared "${title}" with you on Bandmate`,
      songSharedBody: (actor, title) =>
        `${actor} invited you to collaborate on the chord sheet "${title}".`,
      songSharedCta: "Open song",
      setlistSharedSubject: (actor, title) =>
        `${actor} shared the setlist "${title}" with you on Bandmate`,
      setlistSharedBody: (actor, title) =>
        `${actor} invited you to collaborate on the setlist "${title}".`,
      setlistSharedCta: "Open setlist",
      bandAddedSubject: (bandName) => `You were added to ${bandName} on Bandmate`,
      bandAddedBody: (bandName, actor) =>
        actor
          ? `${actor} added you to the band "${bandName}" on Bandmate. You now have access to its shared songs and setlists.`
          : `You were added to the band "${bandName}" on Bandmate. You now have access to its shared songs and setlists.`,
      bandAddedCta: "View band",
    },
  },
  es: {
    footer: {
      productUpdatesReason:
        "Recibiste este correo porque activaste las novedades de producto de Bandmate.",
      activityReason:
        "Recibiste este correo porque tienes activadas las notificaciones de actividad en tu cuenta de Bandmate.",
      transactionalReason:
        "Recibiste este correo porque tienes una cuenta en Bandmate.",
      managePreferences: "Preferencias de correo",
      unsubscribe: "Cancelar suscripción",
    },
    welcome: {
      subject: "¡Te damos la bienvenida a Bandmate!",
      preheader: "Tus acordes, setlists y banda, listos para el ensayo y el escenario.",
      greetingNamed: (name: string) => `Hola ${name}, ¡te damos la bienvenida a Bandmate!`,
      greetingGeneric: "¡Te damos la bienvenida a Bandmate!",
      intro:
        "Tu cuenta ya está lista. Esto es lo que puedes hacer desde ahora para preparar tu próximo ensayo o concierto:",
      bullets: [
        "Crea o importa cifrados y cambia la tonalidad con un toque, incluido el sistema Nashville.",
        "Arma tus setlists y compártelos con tu banda para que todos toquen en sintonía.",
        "Activa el autoscroll y el metrónomo visual para tocar en modo interpretación sin usar las manos.",
      ],
      cta: "Abrir Bandmate",
    },
    activity: {
      songSharedSubject: (actor, title) =>
        `${actor} compartió "${title}" contigo en Bandmate`,
      songSharedBody: (actor, title) =>
        `${actor} te invitó a colaborar en el cifrado de "${title}".`,
      songSharedCta: "Abrir canción",
      setlistSharedSubject: (actor, title) =>
        `${actor} compartió el setlist "${title}" contigo en Bandmate`,
      setlistSharedBody: (actor, title) =>
        `${actor} te invitó a colaborar en el setlist "${title}".`,
      setlistSharedCta: "Abrir setlist",
      bandAddedSubject: (bandName) => `Te agregaron a ${bandName} en Bandmate`,
      bandAddedBody: (bandName, actor) =>
        actor
          ? `${actor} te agregó a la banda "${bandName}" en Bandmate. Ya tienes acceso a sus canciones y setlists compartidos.`
          : `Te agregaron a la banda "${bandName}" en Bandmate. Ya tienes acceso a sus canciones y setlists compartidos.`,
      bandAddedCta: "Ver banda",
    },
  },
};
