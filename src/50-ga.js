(function (Racer) {
  'use strict';

  const { clamp, mulberry32, hashSeed, gaussian } = Racer.math;

  function createEvolver(options) {
    const config = options.config;
    const track = options.track;
    const baseSeed = options.seed != null ? options.seed : config.seed;
    const sizes = Racer.nn.layerSizes(config);
    const genomeLength = Racer.nn.genomeLength(sizes);
    const ga = config.ga;
    let timeLimitSeconds = options.timeLimitSeconds;
    let lapLimit = options.lapLimit != null ? Math.max(1, Math.floor(options.lapLimit)) : 2;

    const rngInit = mulberry32(hashSeed(baseSeed, 0x51ed));
    let population = [];
    for (const genome of options.genomes || []) {
      if (population.length >= ga.population) break;
      if (!genome || genome.length !== genomeLength) {
        throw new Error(`Population genome length must be ${genomeLength}`);
      }
      population.push(genome instanceof Float32Array ? genome.slice() : Float32Array.from(genome));
    }
    while (population.length < ga.population) {
      population.push(Racer.nn.randomGenome(sizes, rngInit));
    }

    let generation = 0;
    const history = [];
    let bestEverFitness = -Infinity;
    let bestEverGenome = null;
    let bestEverGeneration = -1;
    let lastSummary = null;
    let episode = null;

    function sortResults(results) {
      return results.slice().sort((a, b) => {
        if (b.fitness !== a.fitness) return b.fitness - a.fitness;
        return a.steps - b.steps;
      });
    }

    function tournament(sorted, rng) {
      const size = Math.max(1, Math.floor(ga.tournament || 1));
      let best = null;
      for (let k = 0; k < size; k++) {
        const pick = sorted[Math.floor(rng() * sorted.length)];
        if (!best || pick.fitness > best.fitness) best = pick;
      }
      return best;
    }

    function crossover(a, b, rng) {
      const child = new Float32Array(genomeLength);
      for (let i = 0; i < genomeLength; i++) {
        child[i] = rng() < 0.5 ? a[i] : b[i];
      }
      return child;
    }

    function mutate(genome, rng) {
      const resetRate = clamp(ga.resetRate || 0, 0, 1);
      const mutationRate = clamp(ga.mutationRate || 0, 0, 1);
      const sigma = Math.max(0, ga.mutationSigma || 0);
      for (let i = 0; i < genome.length; i++) {
        if (rng() < resetRate) {
          genome[i] = gaussian(rng) * 0.5;
        } else if (rng() < mutationRate) {
          genome[i] = clamp(genome[i] + gaussian(rng) * sigma, -5, 5);
        }
      }
      return genome;
    }

    function breed(sorted, rng) {
      const target = Math.max(1, Math.floor(ga.population || 1));
      const next = [];
      const eliteCount = Math.min(
        Math.max(0, Math.floor(ga.elite || 0)),
        target,
        sorted.length
      );
      for (let i = 0; i < eliteCount; i++) {
        next.push(sorted[i].genome.slice());
      }
      const crossoverRate = clamp(ga.crossoverRate || 0, 0, 1);
      while (next.length < target) {
        const mother = tournament(sorted, rng);
        const father = tournament(sorted, rng);
        const child =
          ga.crossover !== false && rng() < crossoverRate
            ? crossover(mother.genome, father.genome, rng)
            : mother.genome.slice();
        next.push(mutate(child, rng));
      }
      return next;
    }

    function beginGeneration() {
      const episodeOptions = {
        track,
        config,
        genomes: population,
        generation,
        lapLimit
      };
      if (timeLimitSeconds !== undefined) episodeOptions.maxSeconds = timeLimitSeconds;
      episode = Racer.episode.createEpisode(episodeOptions);
      return episode;
    }

    function setTimeLimit(value) {
      timeLimitSeconds = value;
    }

    function setLapLimit(value) {
      lapLimit = Math.max(1, Math.floor(value || 2));
    }

    function completeGeneration(ep) {
      if (!ep) ep = episode;
      if (!ep) throw new Error('no active generation');
      const results = ep.finish();
      const sorted = sortResults(results);
      const rng = mulberry32(hashSeed(baseSeed, generation + 1));

      const mean = results.reduce((sum, r) => sum + r.fitness, 0) / results.length;
      const best = sorted[0];

      if (best.fitness > bestEverFitness) {
        bestEverFitness = best.fitness;
        bestEverGenome = best.genome.slice();
        bestEverGeneration = ep.generation;
      }

      const summary = {
        generation: ep.generation,
        bestFitness: best.fitness,
        meanFitness: mean,
        bestIndex: best.index,
        alive: ep.aliveCount,
        finished: ep.finishedCount,
        laps: best.laps || 0,
        time: ep.simTime,
        steps: ep.stepCount,
        bestGenome: best.genome
      };

      history.push({
        generation: summary.generation,
        bestFitness: summary.bestFitness,
        meanFitness: summary.meanFitness,
        finished: summary.finished,
        laps: summary.laps,
        time: summary.time
      });
      lastSummary = summary;

      population = breed(sorted, rng);
      generation = ep.generation + 1;
      episode = null;
      return summary;
    }

    function runGeneration() {
      const ep = beginGeneration();
      while (!ep.done) ep.tick(30);
      return completeGeneration(ep);
    }

    function runGenerations(count) {
      const out = [];
      for (let i = 0; i < count; i++) out.push(runGeneration());
      return out;
    }

    function getStats() {
      return {
        generation,
        bestEverFitness: isFinite(bestEverFitness) ? bestEverFitness : 0,
        bestEverGenome: bestEverGenome ? Array.from(bestEverGenome) : null,
        bestEverGeneration,
        history: history.slice(),
        lastSummary
      };
    }

    return {
      config,
      track,
      get generation() {
        return generation;
      },
      get population() {
        return population;
      },
      get bestEverFitness() {
        return bestEverFitness;
      },
      get bestEverGenome() {
        return bestEverGenome;
      },
      get bestEverGeneration() {
        return bestEverGeneration;
      },
      get history() {
        return history;
      },
      get episode() {
        return episode;
      },
      beginGeneration,
      completeGeneration,
      runGeneration,
      runGenerations,
      setTimeLimit,
      setLapLimit,
      getStats
    };
  }

  Racer.createEvolver = createEvolver;
})(typeof globalThis !== 'undefined' ? (globalThis.Racer = globalThis.Racer || {}) : this);
