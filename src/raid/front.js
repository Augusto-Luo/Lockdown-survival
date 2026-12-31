// The way in: everything a player sees before a match. The entrance with its two doors, the room
// and its lobby, and the deployment sequence. None of it needs the map.
//
// The world (level, physics, weather, weapons, enemies, HUD and the match in src/raid/raid.js) is
// built by `loadWorld` the first time a match deploys, under the sequence's flat colour.
// The lobby only loads the weapons visible on its stage. Map downloads wait for deployment.
//
// Until then this object is `context.game`: state "title", nothing to update. Once the world is
// there the match controller takes that place and reaches the screens through this one.
import { createMenus } from "../ui/menus.js";
import { createPrepUI } from "../ui/prep.js";
import { createInventory } from "./inventory.js";
import { kitDef } from "./kits.js";
import { itemDef } from "./items.js";
import { BOUNTY, HUNT_LINE } from "../match/bounty-config.js";
import { skirmishBrief } from "../match/skirmish-view.js";
import { createLocalTransport } from "../net/local-transport.js";
import { createWsTransport, resolveRelayUrl } from "../net/ws-transport.js";
import { createHostGate, isLocalHost } from "../net/host-key.js";
import { predict } from "../net/predicted-client.js";
import { applyAction, createRoom, keepsGear, matchSetup, seatOf } from "../net/room.js";
import { quitNote } from "../net/sync.js";
import { forgetPlayerSaves } from "../app/forget-saves.js";
import { shutterSwap } from "../ui/shutter.js";
import { createDeployIntro, DEPLOY } from "../ui/deploy-intro.js";
import { squadColour, squadInk, squadNumber } from "../ui/squad-colours.js";
import { gateDoorCentres } from "../world/campus-level.js";

// A frame reaches the screen before the next piece of the world is built, so the readout on the
// sequence moves. With the page hidden no frame comes: the timer lets the build go on.
const paintGap = () => new Promise((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; resolve(); } };
  requestAnimationFrame(() => setTimeout(go, 0));
  setTimeout(go, 80);
});

function createFront(context, { loadWorld }) {
  const { input, events } = context;
  let match = null; // the match controller (src/raid/raid.js), once the world is there
  let building = false; // a deployment is building the world

  // ---------------------------------------------------------------- login and the room

  // No accounts and no saves: a name makes a player for as long as the page is open. The room
  // lives behind a transport, and the screens cannot tell which:
  //   a relay address (the build's VITE_RELAY_URL, or ?relay=ws://... in the address)
  //       the room is in the relay (server/relay.mjs) and the other humans in it are real: one
  //       match for everybody (src/net/match-link.js). The relay checks the admin entrance.
  //   none
  //       the room is in this page (src/net/local-transport.js) and every other seat is a bot.
  forgetPlayerSaves();
  const inventory = createInventory();
  const relayUrl = resolveRelayUrl(context.params.relay || import.meta.env?.VITE_RELAY_URL || "");
  // Who may come in by the admin entrance of a room in this page: the deployment's key when it
  // has one (VITE_HOST_KEY at build time); on a local run without one, any passphrase.
  const hostGate = createHostGate({
    key: import.meta.env?.VITE_HOST_KEY || "",
    local: Boolean(import.meta.env?.DEV) || isLocalHost(location.hostname),
  });
  // ?lag=200 puts the in-page authority that many milliseconds away, to feel the lobby as over a network.
  const transport = relayUrl
    ? createWsTransport({ url: relayUrl })
    : createLocalTransport({ hostGate, lagMs: Number(context.params.lag) || 0 });
  const session = {
    client: null,
    unsubscribe: null,
    launched: 0, // the room's launch counter last deployed, so one launch deploys once
    out: null, // { match, cores }: the last hunt this player left early (src/raid/raid.js), for the lobby
    get me() { return session.client?.id || null; },
    get room() { return session.client?.room || null; },
    // Match traffic to the other players of the room: only a network transport has one.
    get channel() { return session.client?.channel || null; },
    get record() { return inventory.state.record; },
    send: (action) => (session.client ? session.client.send(action) : Promise.resolve({ ok: false, error: "请先创建玩家" })),
  };

  // `role` is the entrance the title screen was asked for: "admin" (opens the room, with the
  // passphrase) or "player". The transport decides whether to grant it.
  // report(0..1): the lobby's six figures are being made ready, still on the title.
  async function login(name, role = "player", passphrase = "", report) {
    if (session.client) return { ok: true };
    try {
      // The room is predicted on this side (src/net/predicted-client.js): what this player does
      // shows at once, whatever the distance to the authority.
      const client = predict(await transport.connect({ name, role, passphrase }));
      session.client = client;
      session.launched = client.room.match;
      session.armed = client.room.arm;
      session.unsubscribe = client.subscribe(onRoom);
      // The connection to the relay ended on its own: back to the entrance, with the reason.
      session.unclose = client.onClose((error) => logout(error || "与中继的连接断开了。"));
      // Cross over when the lobby can show everybody at once, not one by one as they load.
      await prep.prepare(report);
      if (session.client !== client) return { ok: true }; // the room went away meanwhile
      await cut(() => { if (session.client === client) prep.open(); }, lobbyFaces());
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message, field: error.code === "host" ? "passphrase" : "name" };
    }
  }

  // `notice` goes on the title's entrance, for a player who did not leave by choice.
  async function logout(notice = "") {
    const client = session.client;
    if (!client) return;
    intro.drop();
    session.unsubscribe?.();
    session.unclose?.();
    session.client = session.out = null;
    session.unsubscribe = session.unclose = null;
    match?.left?.(); // a networked match this player was in goes on without them
    input.exitLock?.();
    match?.leaveMatch();
    await client.leave();
    // the tally belonged to the player who just left
    Object.assign(inventory.state.record, { matches: 0, wins: 0, kills: 0 });
    prep.isOpen && prep.hide();
    menus.resetLogin(notice);
    menus.show("title");
    prep.warm(); // for whoever logs in next
  }

  // Every room change from any client lands here.
  function onRoom(room, action) {
    // An admin moved this player out of the room: back to the entrance.
    if (!room.players[session.me]) {
      logout("你已被管理员移出房间。");
      return;
    }
    match?.onRoom?.(room, action); // a networked match hears who left it
    prep.refresh();
    // Everyone is ready: the deployment sequence counts down over the lobby. A ready taken back
    // (anyone's) calls it off and the lobby is there again.
    if (room.phase === "countdown" && room.arm !== session.armed) {
      session.armed = room.arm;
      intro.arm(introInfo(room));
      prep.cover(true);
    } else if (room.phase === "lobby") {
      // Called off (or a count this side guessed and the authority did not start): the next
      // countdown is a new one whatever its number.
      session.armed = -1;
      if (intro.active && !intro.committed) {
        intro.abort();
        prep.cover(false);
      }
    }
    if (room.phase === "launching" && room.match !== session.launched) {
      session.launched = room.match;
      deploy(matchSetup(room, session.me));
    }
  }

  // Leave the debrief behind the same shutter used to enter the lobby. The login
  // screen is only for players without a session (including a lost connection).
  function openRoom() {
    const client = session.client;
    if (!client) {
      match?.leaveMatch();
      // Local autostart skipped the lobby and played in a throwaway room.
      if (!relayUrl) return login("测试");
      menus.resetLogin();
      menus.show("title");
      return;
    }
    return cut(() => {
      if (session.client !== client) return;
      match?.leaveMatch();
      prep.open();
    }, lobbyFaces());
  }

  // ---------------------------------------------------------------- transitions

  // Screen changes around the lobby run behind the print-slab shutter, dressed in the colour and
  // number of the squad the player sits in.
  const uiRoot = document.getElementById("ui");
  const cut = (swap, faces, cols = 3) => shutterSwap(uiRoot, { cols, faces }, swap);
  // From everyone ready to the first frame of the match (src/ui/deploy-intro.js).
  const intro = createDeployIntro({
    host: uiRoot,
    still: () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
    onTick: (left) => events.emit(left ? "ui:hover" : "ui:click", {}),
    onAbort: () => session.send({ type: "setReady", ready: false }),
    onCharge: (on) => events.emit("deploy:charge", { on }), // audio/audio.js: the launch music
  });
  // What the sequence's card says: the squad, the match, who is in it. The gates are drawn from
  // the map's constants, since the level itself may not be there yet.
  function introInfo(room) {
    const squad = room.squads.find((entry) => entry.id === seatOf(room, session.me)?.squad) || room.squads[0];
    const crew = squad.seats.map((seat) => (seat.player ? room.players[seat.player]?.name : BOUNTY.archetypes[seat.bot.archetype].name)).filter(Boolean);
    const gates = gateDoorCentres();
    const identity = { id: squad.id, callsign: squad.callsign, name: squad.name, colour: squadColour(squad.id) };
    if (room.settings.mode === "skirmish") {
      // 3v3 对抗: the arena and the ladder; the gates are on the card as the doors that stay shut
      const brief = skirmishBrief(room.settings);
      return {
        squad: identity,
        lines: [brief.intro.head, `${squad.name}小队 · ${crew.join(" / ")}`],
        notes: brief.intro.notes,
        gates,
      };
    }
    const me = room.players[session.me], kit = kitDef(me?.kit, squad.id);
    const supplies = keepsGear(room, me) ? `${me.gear.guns.filter(Boolean).map((id) => itemDef(id).name).join(" + ")}  /  上局装备` : kit.secondary
      ? `LEVER + REVOLVER  /  ${kit.name}包 · 重型弹 ×${kit.supplies.find(item => item.id === "ammo_heavy").qty}`
      : `${kit.name}包`;
    return {
      squad: identity,
      lines: ["3V3 BOUNTY EXTRACTION | SECTOR FOLD", `${squad.name}小队 · ${crew.join(" / ")}`],
      notes: [HUNT_LINE, supplies],
      gates,
    };
  }
  function ownSquad() {
    const room = session.room;
    return room?.squads.find((entry) => entry.id === seatOf(room, session.me)?.squad) || null;
  }
  function lobbyFaces() {
    const squad = ownSquad();
    const colour = squad ? squadColour(squad.id) : "var(--ax-paper)";
    return [
      { color: colour, ink: squadInk(squad?.id), big: squad ? squadNumber(squad.id) : "", text: squad ? `${squad.callsign} // ${squad.name}` : "LOBBY" },
      { kind: "grid", text: "LOBBY // 大厅" },
      { kind: "dither", color: colour },
    ];
  }
  function deployFaces(setup) {
    const squad = setup?.own ? BOUNTY.teams.find((team) => team.id === setup.own) : ownSquad();
    const colour = squad ? squadColour(squad.id) : "var(--ax-paper)";
    return [
      { color: colour, ink: squadInk(squad?.id), big: squad ? squadNumber(squad.id) : "GO", text: "DEPLOYING // 部署中" },
      { kind: "grid", text: "INSERTION · SECTOR FOLD" },
      { kind: "dither", color: colour },
      { color: "var(--ax-paper)", text: squad ? `${squad.callsign} // ${squad.name}` : "3V3" },
    ];
  }

  // A raid without the room (?shot=1, ?autostart=1, the benchmark): a throwaway solo room.
  function soloSetup() {
    if (session.client) return matchSetup(session.room, session.me);
    const { room } = applyAction(createRoom(), { type: "join", by: "solo", name: "测试" });
    const setup = matchSetup(room, "solo");
    // ?mode=skirmish (&arena=gallery|tower|station &kills=1|2|3): the throwaway room plays 3v3 对抗
    // (unknown values fall back to the defaults, src/match/skirmish-config.js).
    const { mode, arena, kills } = context.params;
    if (mode === "skirmish") Object.assign(setup.settings, { mode, ...(arena && { arena }), ...(kills && { killsPerLevel: Number(kills) }) });
    return setup;
  }

  // ---------------------------------------------------------------- deployment

  // The first world load can reuse the gun geometry shown in the lobby.
  async function world(setup, report) {
    context.loadout = { primary: setup?.local?.gear?.guns[0] || kitDef(setup?.local?.kit || inventory.state.loadout.kit, setup?.own, setup?.settings?.mode === "skirmish").primary };
    return loadWorld(report, setup?.settings);
  }

  // A deployment from the room runs under the deployment sequence: the world is built (the first
  // time) and the match set up once the screen is one flat colour, and the match goes live as the
  // colour breaks up. Without a room nobody counted in: the quick shutter.
  function deploy(setup) {
    if (menus.transitioning || building || match?.deploying || intro.committed) return;
    const landed = () => {
      // the card's second line is the bounty contract's; a 3v3 对抗 match words its own
      const line = document.querySelector(".loc-card span");
      if (line) {
        line.dataset.bounty ??= line.textContent;
        const brief = setup?.settings?.mode === "skirmish" ? skirmishBrief(setup.settings) : null;
        line.textContent = brief ? `${brief.arenaName} · 击杀升级武器 · ${brief.guns.length} 把打完获胜 // 按 M 查看战场` : line.dataset.bounty;
      }
      menus.locationCard(true);
      setTimeout(() => menus.locationCard(false), 3600);
    };
    if (!session.client) {
      menus.transition(async () => {
        const flow = await world(setup);
        await flow.start(setup);
        if (flow.state === "playing") landed();
      }, deployFaces(setup));
      return;
    }
    if (!intro.active) intro.arm(introInfo(session.room), { from: DEPLOY.zero }); // a launch this page did not see counted in
    const client = session.client;
    const covered = intro.commit();
    // Still inside the grace period of the click that readied up: take the mouse now, so the match
    // does not open with "click to capture".
    if (navigator.userActivation?.isActive) input.requestLock?.();
    building = true;
    (async () => {
      let flow = null;
      try {
        await covered;
        flow = await world(setup, async (label, fraction) => {
          intro.progress(label, fraction);
          await paintGap();
        });
      } catch (error) {
        console.error("无法载入战区", error);
      } finally {
        building = false;
      }
      if (session.client !== client) return;
      if (!flow) {
        // The files did not arrive: back in the lobby, not ready, with the reason on it. A match
        // shared with others goes on without this player (the host's AI takes the seat); a room of
        // one's own is called back, and so is a match whose host this page was to be.
        intro.drop();
        input.exitLock?.();
        if (session.channel && setup.host && setup.host !== session.me) session.channel.send(quitNote(setup.match), setup.host);
        else await session.send({ type: "endMatch" });
        prep.cover(false);
        prep.say("战区数据没有载入成功，请检查网络后再准备一次。");
        return;
      }
      const go = await flow.start(setup, { hold: true });
      if (session.client !== client) return;
      if (!go) return intro.drop(); // the deployment failed and start() went back to the room
      await intro.release(() => {
        go();
        landed();
      }, (lead) => events.emit("deploy:boot", { lead })); // the start-up phrase (audio/score.js)
    })();
  }

  const menus = createMenus(context, {
    lobby: openRoom,
    resume: () => match?.resume(),
    login: (name, role, passphrase, report) => login(name, role, passphrase, report),
    titled: () => prep.warm(), // the title has printed in
    hostMode: relayUrl ? "relay" : hostGate.mode,
    logout: () => logout(),
    abandon: () => match?.abandon(),
    spectate: () => match?.spectate(),
  });
  const prep = createPrepUI(context, { session, menus });

  const front = {
    state: "title",
    inventory,
    prep,
    menus,
    session,
    intro,
    openRoom,
    soloSetup,
    update: () => false,
    pause() {},
    resume() {},
    // A match asked for before the world is there (a test, a tool): build it, then start.
    start: async (setup, options) => (await world(setup)).start(setup, options),
    snapshot: () => ({
      state: "title",
      world: building ? "building" : "none",
      data: prep.weaponProgress,
      record: { ...inventory.state.record },
      room: session.room ? { phase: session.room.phase, match: session.room.match, me: session.me, humans: session.room.order.length } : null,
    }),
    soloSettings: () => soloSetup().settings, // what a run that starts in a match is played on
    // The world is there: from here on the match controller is the game.
    attach(flow) {
      match = flow;
    },
  };

  menus.show("title");
  if (!context.params.autostart && !context.params.shot) prep.fetch();
  // ?lobby=admin | player (&name=...): straight into the room, for local testing.
  // (The admin door only opens this way where any passphrase does: never put a real one in an address.)
  if (context.params.lobby) {
    const entered = login(context.params.name || "测试员", context.params.lobby === "admin" ? "admin" : "player", "local-test");
    // ?lobby=admin&mode=skirmish (&arena= &kills=): the room opens on those settings (the reducer checks them).
    const { mode, arena, kills } = context.params;
    if (mode && context.params.lobby === "admin") Promise.resolve(entered).then(() => session.send({ type: "setSettings", mode, ...(arena && { arena }), ...(kills && { killsPerLevel: Number(kills) }) }));
  }
  return front;
}

export { createFront };
