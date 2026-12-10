import type { Logger } from '../../../shared/logging/Logger';
import { Quiz } from '../domain/Quiz';
import type { QuizRepository } from '../application/QuizRepository';

export const SEED_QUIZ_ID = 'seed-sistemas-distribuidos';
export const SEED_GENERAL_CULTURE_QUIZ_ID = 'seed-cultura-general';
export const SEED_SCIENCE_TECH_QUIZ_ID = 'seed-ciencia-tecnologia';
export const SEED_HISTORY_GEO_QUIZ_ID = 'seed-historia-geografia';
export const SEED_ENTERTAINMENT_SPORTS_QUIZ_ID = 'seed-entretenimiento-deportes';
const SEED_CREATED_AT = 1767225600000;
const SEED_GENERAL_CULTURE_CREATED_AT = 1767225660000;
const SEED_SCIENCE_TECH_CREATED_AT = 1767225720000;
const SEED_HISTORY_GEO_CREATED_AT = 1767225780000;
const SEED_ENTERTAINMENT_SPORTS_CREATED_AT = 1767225840000;

function buildSeedQuiz(): Quiz {
  return Quiz.create({
    id: SEED_QUIZ_ID,
    title: 'Trivia de Sistemas Distribuidos',
    createdAt: SEED_CREATED_AT,
    questions: [
      {
        id: 'seed-sd-q1',
        text: '¿Qué propiedad de un sistema distribuido le permite seguir funcionando aunque falle un nodo?',
        options: ['Consistencia fuerte', 'Tolerancia a fallos', 'Latencia cero', 'Acoplamiento fuerte'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-sd-q2',
        text: '¿Qué algoritmo de consenso se usa habitualmente para elegir un líder?',
        options: ['Bubble Sort', 'Raft', 'Dijkstra', 'HTTP'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-sd-q3',
        text: '¿Qué significa el modo WAL de SQLite?',
        options: ['Write-Ahead Logging', 'Web Access Layer', 'Wide Area Link', 'Write-After Lock'],
        correctOptionIndex: 0,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-sd-q4',
        text: 'En una arquitectura activo-pasivo, ¿qué hace el nodo pasivo?',
        options: [
          'Solo atiende lecturas',
          'Replica el estado y asume el rol si el activo falla',
          'Genera todo el tráfico',
          'No participa en el clúster',
        ],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-sd-q5',
        text: '¿Qué es el split-brain en un clúster?',
        options: [
          'Dividir la base de datos en tablas',
          'Dos nodos creyéndose líderes al mismo tiempo',
          'Un tipo de índice',
          'Una técnica de caché',
        ],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
    ],
  });
}

function buildGeneralCultureQuiz(): Quiz {
  return Quiz.create({
    id: SEED_GENERAL_CULTURE_QUIZ_ID,
    title: 'Trivia de Cultura General',
    createdAt: SEED_GENERAL_CULTURE_CREATED_AT,
    questions: [
      {
        id: 'seed-cg-q1',
        text: '¿Cuál es el planeta más grande del sistema solar?',
        options: ['Saturno', 'Júpiter', 'Neptuno', 'Urano'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-cg-q2',
        text: '¿En qué año llegó el ser humano a la Luna por primera vez?',
        options: ['1965', '1969', '1972', '1959'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-cg-q3',
        text: '¿Cuál es el río más caudaloso del mundo?',
        options: ['Nilo', 'Misisipi', 'Amazonas', 'Yangtsé'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-cg-q4',
        text: '¿Quién pintó "La noche estrellada"?',
        options: ['Pablo Picasso', 'Claude Monet', 'Vincent van Gogh', 'Salvador Dalí'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-cg-q5',
        text: '¿Cuál es el símbolo químico del oro?',
        options: ['Ag', 'Au', 'Fe', 'Gd'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-cg-q6',
        text: '¿Cuál es la capital de Australia?',
        options: ['Sídney', 'Melbourne', 'Canberra', 'Brisbane'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-cg-q7',
        text: '¿Cuántos huesos tiene aproximadamente el cuerpo humano adulto?',
        options: ['186', '206', '226', '256'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-cg-q8',
        text: '¿Qué país tiene la mayor cantidad de islas en el mundo?',
        options: ['Indonesia', 'Filipinas', 'Suecia', 'Japón'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-cg-q9',
        text: '¿Quién escribió "Cien años de soledad"?',
        options: [
          'Mario Vargas Llosa',
          'Julio Cortázar',
          'Gabriel García Márquez',
          'Jorge Luis Borges',
        ],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-cg-q10',
        text: '¿Cuál es el océano más grande de la Tierra?',
        options: ['Atlántico', 'Índico', 'Ártico', 'Pacífico'],
        correctOptionIndex: 3,
        timeLimitMs: 20000,
      },
    ],
  });
}

function buildScienceTechQuiz(): Quiz {
  return Quiz.create({
    id: SEED_SCIENCE_TECH_QUIZ_ID,
    title: 'Trivia de Ciencia y Tecnología',
    createdAt: SEED_SCIENCE_TECH_CREATED_AT,
    questions: [
      {
        id: 'seed-ct-q1',
        text: '¿Cuál es el gas más abundante en la atmósfera terrestre?',
        options: ['Oxígeno', 'Dióxido de carbono', 'Nitrógeno', 'Argón'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ct-q2',
        text: '¿Qué científico formuló la teoría de la relatividad?',
        options: ['Isaac Newton', 'Albert Einstein', 'Nikola Tesla', 'Galileo Galilei'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ct-q3',
        text: '¿Cuál es la velocidad aproximada de la luz en el vacío?',
        options: ['300.000 km/s', '150.000 km/s', '30.000 km/s', '1.000.000 km/s'],
        correctOptionIndex: 0,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ct-q4',
        text: '¿Qué órgano del cuerpo humano produce la insulina?',
        options: ['Hígado', 'Riñón', 'Páncreas', 'Bazo'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ct-q5',
        text: '¿Qué significa la sigla "HTTP"?',
        options: [
          'HyperText Transfer Protocol',
          'High Transmission Text Program',
          'Hyperlink Tracking Transfer Process',
          'Host Terminal Transfer Protocol',
        ],
        correctOptionIndex: 0,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ct-q6',
        text: '¿Cuál es el metal líquido a temperatura ambiente?',
        options: ['Galio', 'Mercurio', 'Plomo', 'Sodio'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ct-q7',
        text: '¿Quién es considerada la primera programadora de la historia?',
        options: ['Grace Hopper', 'Marie Curie', 'Ada Lovelace', 'Margaret Hamilton'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ct-q8',
        text: '¿Cuál es la unidad de medida de la resistencia eléctrica?',
        options: ['Voltio', 'Amperio', 'Vatio', 'Ohmio'],
        correctOptionIndex: 3,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ct-q9',
        text: '¿Qué planeta es conocido como el "planeta rojo"?',
        options: ['Venus', 'Marte', 'Mercurio', 'Júpiter'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ct-q10',
        text: '¿Cuántos bits conforman un byte?',
        options: ['4', '8', '16', '32'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
    ],
  });
}

function buildHistoryGeoQuiz(): Quiz {
  return Quiz.create({
    id: SEED_HISTORY_GEO_QUIZ_ID,
    title: 'Trivia de Historia y Geografía',
    createdAt: SEED_HISTORY_GEO_CREATED_AT,
    questions: [
      {
        id: 'seed-hg-q1',
        text: '¿En qué año cayó el Muro de Berlín?',
        options: ['1985', '1989', '1991', '1993'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-hg-q2',
        text: '¿Cuál es el país más grande del mundo por superficie?',
        options: ['Canadá', 'China', 'Estados Unidos', 'Rusia'],
        correctOptionIndex: 3,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-hg-q3',
        text: '¿Qué civilización antigua construyó Machu Picchu?',
        options: ['Maya', 'Azteca', 'Inca', 'Olmeca'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-hg-q4',
        text: '¿Cuál es la capital de Japón?',
        options: ['Kioto', 'Osaka', 'Tokio', 'Yokohama'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-hg-q5',
        text: '¿En qué continente se encuentra el desierto del Sahara?',
        options: ['Asia', 'África', 'América', 'Oceanía'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-hg-q6',
        text: '¿Cuál es la montaña más alta del mundo sobre el nivel del mar?',
        options: ['K2', 'Aconcagua', 'Monte Everest', 'Kilimanjaro'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-hg-q7',
        text: '¿En qué año comenzó la Segunda Guerra Mundial?',
        options: ['1914', '1936', '1939', '1941'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-hg-q8',
        text: '¿Qué estrecho separa Europa de África?',
        options: ['Estrecho de Bering', 'Estrecho de Magallanes', 'Estrecho de Gibraltar', 'Estrecho de Ormuz'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-hg-q9',
        text: '¿Cuál es la capital de Canadá?',
        options: ['Toronto', 'Vancouver', 'Montreal', 'Ottawa'],
        correctOptionIndex: 3,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-hg-q10',
        text: '¿Qué emperador francés fue derrotado en la batalla de Waterloo?',
        options: ['Luis XIV', 'Napoleón Bonaparte', 'Carlomagno', 'Enrique IV'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
    ],
  });
}

function buildEntertainmentSportsQuiz(): Quiz {
  return Quiz.create({
    id: SEED_ENTERTAINMENT_SPORTS_QUIZ_ID,
    title: 'Trivia de Cine, Música y Deportes',
    createdAt: SEED_ENTERTAINMENT_SPORTS_CREATED_AT,
    questions: [
      {
        id: 'seed-ed-q1',
        text: '¿Cada cuántos años se celebran los Juegos Olímpicos de Verano?',
        options: ['2 años', '3 años', '4 años', '5 años'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ed-q2',
        text: '¿Qué banda británica lanzó el álbum "Abbey Road"?',
        options: ['Queen', 'The Rolling Stones', 'The Beatles', 'Pink Floyd'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ed-q3',
        text: '¿Cuántos jugadores de un mismo equipo están en cancha al inicio de un partido de fútbol?',
        options: ['9', '10', '11', '12'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ed-q4',
        text: '¿Quién dirigió la película "Jurassic Park" (1993)?',
        options: ['James Cameron', 'Steven Spielberg', 'George Lucas', 'Christopher Nolan'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ed-q5',
        text: '¿Qué país ganó la Copa Mundial de Fútbol de 2022?',
        options: ['Francia', 'Brasil', 'Argentina', 'Alemania'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ed-q6',
        text: '¿Cuántas cuerdas tiene normalmente una guitarra clásica?',
        options: ['4', '5', '6', '8'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ed-q7',
        text: '¿En qué deporte se destaca el torneo de Wimbledon?',
        options: ['Golf', 'Tenis', 'Críquet', 'Bádminton'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ed-q8',
        text: '¿Qué estudio de animación creó "Toy Story"?',
        options: ['DreamWorks', 'Studio Ghibli', 'Pixar', 'Illumination'],
        correctOptionIndex: 2,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ed-q9',
        text: '¿Quién es conocido como el "Rey del Pop"?',
        options: ['Elvis Presley', 'Michael Jackson', 'Prince', 'Freddie Mercury'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-ed-q10',
        text: '¿Cuántos puntos vale un tiro libre encestado en baloncesto?',
        options: ['1 punto', '2 puntos', '3 puntos', '4 puntos'],
        correctOptionIndex: 0,
        timeLimitMs: 20000,
      },
    ],
  });
}

export function seedDefaultQuiz(quizzes: QuizRepository, logger: Logger): void {
  const seedQuizzes = [
    buildSeedQuiz(),
    buildGeneralCultureQuiz(),
    buildScienceTechQuiz(),
    buildHistoryGeoQuiz(),
    buildEntertainmentSportsQuiz(),
  ];

  for (const quiz of seedQuizzes) {
    if (quizzes.findById(quiz.id)) {
      logger.info('Quiz de ejemplo ya presente', { quizId: quiz.id });
      continue;
    }

    const databaseWasEmpty = quizzes.list().length === 0;
    quizzes.save(quiz);
    logger.info('Quiz de ejemplo insertado automáticamente', {
      quizId: quiz.id,
      title: quiz.title,
      questions: quiz.questions.length,
      databaseWasEmpty,
    });
  }
}
