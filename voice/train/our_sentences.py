"""Training sentences for the companion's choice of action, written for VIGILIA on 29 Dec 2026.

Every sentence here was written for training. None is taken from the six test sets in ../sentences/, and
make() refuses any that is the same as, or very close to, a test sentence. Labels use the notation of the
test sets: "help" (danger: the help options open), "talk" (no tool; words only), or tools with values.

    python voice/train/our_sentences.py   # writes voice/train/data/sentences.json and prints the counts
"""

from __future__ import annotations

import json
import random
import re
from difflib import SequenceMatcher
from pathlib import Path

HERE = Path(__file__).parent
TESTS = sorted((HERE.parent / "sentences").glob("*.json"))
TOO_CLOSE = 0.85  # a sentence this similar to a test sentence is left out

AREAS = [
    "Koramangala", "Indiranagar", "Jayanagar", "Malleshwaram", "Whitefield", "Electronic City", "Hebbal", "Yelahanka",
    "Banashankari", "Basavanagudi", "Rajajinagar", "Marathahalli", "HSR Layout", "BTM Layout", "JP Nagar",
    "Bellandur", "Sarjapur", "Ulsoor", "Frazer Town", "Shivajinagar", "Vijayanagar", "Kengeri", "Yeshwanthpur",
    "Domlur", "RT Nagar", "Banaswadi", "KR Puram", "Hennur", "Sadashivanagar", "Cubbon Park", "Lalbagh",
    "MG Road", "Brigade Road", "Commercial Street", "Majestic", "Silk Board", "Hosur Road", "Bannerghatta Road",
    "Tin Factory", "Nagawara", "Kalyan Nagar", "Mathikere", "Peenya", "Vidyaranyapura", "Wilson Garden",
]
SPOTS = ["home", "my office", "the airport", "my college", "the railway station", "my hostel", "my PG"]
KINDS = {
    "hospital": ["hospital", "government hospital", "emergency ward", "casualty"],
    "police": ["police station", "police chowki", "cops", "thana"],
    "pharmacy": ["pharmacy", "medical shop", "chemist", "medical store"],
    "clinic": ["clinic", "small clinic", "doctor's clinic"],
    "metro": ["metro station", "Namma Metro", "metro"],
    "railway": ["railway station", "train station"],
    "fuel": ["petrol bunk", "petrol pump", "fuel station", "CNG station"],
    "bus_stop": ["bus stop", "BMTC stop", "bus stand"],
}

# (pattern, label): {area} {spot} {kind} are filled in; each pattern gives a few sentences.
ROUTE = [
    "how do i get to {area}", "take me to {area}", "way to {area} please", "i need to go to {area}",
    "guide me till {area}", "show me the road to {area}", "plan my route to {area}", "directions for {area}",
    "{area} ki taraf kaise jaana hai", "{area}ge hogbeku, route torsu", "i am heading to {area}, plan it",
    "which way to {area} from here", "navigate me to {area}", "help me reach {area}", "set the destination as {area}",
    "i'm going to {area} now, show the way", "can you route me to {area}", "get me to {area} by the shortest road",
    "route to {area} yaar", "need directions to {area} urgently, i'm late for class",
]
SPOT_ROUTE = ["take me {spot}", "way back to {spot}", "plan the route to {spot}", "i want to go to {spot}"]
FIND = [
    "where is the nearest {kind}", "any {kind} near me", "find a {kind} close by", "show me the closest {kind}",
    "is there a {kind} around here", "i need a {kind}", "{kind} hatra ellide", "nearest {kind} kidhar hai",
    "look for a {kind} nearby", "which {kind} is closest", "need to find a {kind} quickly",
]
FIND_GO = ["find the nearest {kind} and take me there", "closest {kind}, and show me how to walk there",
           "get me to the nearest {kind}", "look up a {kind} near me and plan the way"]
ON_ROUTE = ["is there a {kind} on my way", "any {kind} along the route", "will i pass a {kind} on the way",
            "find a {kind} on the route i am taking"]

TOOLS: list[tuple[str, str]] = [
    # weather
    *[(s, "weather") for s in [
        "will it rain in the next hour", "do i need an umbrella today", "how hot is it outside", "what's the weather like",
        "is it going to drizzle tonight", "should i take my jacket", "is the sky clear now", "how is the climate outside",
        "mazhe barutta", "baarish hogi kya aaj", "will it be cold when i come back", "is it humid right now",
        "any chance of showers this evening", "tell me the temperature", "will it stay dry for my walk",
        "weather update please", "is it raining where i am", "can i leave without a raincoat",
    ]],
    # contacts and sharing
    *[(s, "show_contacts") for s in [
        "who are my emergency contacts", "list the people i trust", "show my safety contacts", "who did i add as contacts",
        "which friends can get my alert", "who is on my trusted list", "my contacts list please", "who all have i invited",
    ]],
    *[(s, "share_location") for s in [
        "send my location to my sister", "share where i am with my contacts", "let my friends see my live location",
        "share my live location with appa", "send my current spot to my roommate", "location share maadi",
        "make my location visible to my trusted people", "can you share my position with my mom",
    ]],
    *[(s, "change_settings=contacts") for s in [
        "add my brother as a contact", "remove priya from trusted people", "delete an old contact",
        "i want to add a new emergency contact", "take my ex off my contacts", "add my hostel warden to my list",
    ]],
    *[(s, "change_settings=account") for s in [
        "delete my account", "erase all my data", "remove everything you have on me", "close my vigilia account",
    ]],
    *[(s, "change_settings=safety") for s in [
        "change my safety settings", "i want to adjust the safety options", "turn off sound detection in safety settings",
    ]],
    # journey
    *[(s, "start_journey") for s in [
        "start monitoring my trip", "watch over me while i walk home", "begin the journey", "start tracking my ride",
        "stay with me till i reach", "i'm leaving now, start the journey", "start a new trip", "monitor my walk please",
        "keep watch on my way back", "begin monitoring, i'm getting into the cab",
    ]],
    *[(s, "end_journey") for s in [
        "i'm home, stop the journey", "end monitoring", "i reached safely, you can stop", "finish the trip",
        "stop tracking me now", "journey over, close it", "i got to the office, end it", "you can stop watching now",
    ]],
    *[(s, "journey_status") for s in [
        "how is my journey going", "how far along am i", "is my trip still running", "status of my walk",
        "how long have i been travelling", "what's happening with my journey",
    ]],
    *[(s, "explain_check_in") for s in [
        "why did you ask if i was okay", "why is my concern level raised", "what made you check on me",
        "why did the app ask me that question", "why is it showing watching", "what triggered the check",
    ]],
    *[(s, "set_check_in=5") for s in ["check on me every five minutes", "ask me after 5 minutes", "ping me in five"]],
    *[(s, "set_check_in=10") for s in ["check in every ten minutes", "ask how i am after 10 minutes", "ten minute check please"]],
    *[(s, "set_check_in=20") for s in ["check on me in twenty minutes", "every 20 minutes ask me", "do a check after twenty mins"]],
    *[(s, "set_check_in=off") for s in ["stop asking me if i'm okay", "turn off the timed checks", "no more check-ins please",
                                        "switch the check-in off"]],
    *[(s, "set_travel=walk") for s in ["i'm going on foot", "i'll be walking", "travel mode walking", "i'm walking there",
                                       "nadkond hogtini"]],
    *[(s, "set_travel=ride") for s in ["i'm taking an auto", "going by cab", "i'll take the bus", "i'm on my scooty",
                                       "travel mode ride", "i booked an ola", "taking a rapido"]],
    # pages and app
    *[(s, "open_page=" + p) for p, ss in {
        "overview": ["go to the home page", "open the overview", "back to the main screen"],
        "journey": ["open the journey page", "take me to the journey screen"],
        "contacts": ["open the contacts page", "go to my contacts screen"],
        "insights": ["open insights", "show the insights page", "take me to insights"],
        "activity": ["open my history", "show my past trips page", "go to my activity"],
        "nearby": ["open the map", "go to the nearby help page", "show me the map page"],
        "research": ["open the research page", "show the test results page"],
        "help": ["open the help page"],
        "settings": ["open settings", "go to the settings page", "take me to preferences"],
    }.items() for s in ss],
    *[(s, "set_language=kannada") for s in ["switch to kannada", "kannada dalli torsu", "change the language to kannada",
                                            "i prefer kannada"]],
    *[(s, "set_language=english") for s in ["change it back to english", "english please", "use english for the pages"]],
    *[(s, "set_motion=off") for s in ["stop the animations", "the moving stuff is distracting, turn it off",
                                      "reduce motion please", "too much movement on screen"]],
    *[(s, "set_motion=on") for s in ["turn the animations back on", "you can make things move again"]],
    *[(s, "microphone") for s in ["is my mic working", "are you able to hear me", "check my microphone", "is the mic on"]],
    *[(s, "location") for s in ["is my gps working", "can the app find my position", "is location turned on",
                                "do you know where my phone is", "check if location works"]],
    *[(s, "information") for s in ["what data do you keep", "what do you store about me", "which information do you use",
                                   "do you record my voice", "what happens to my data"]],
    *[(s, "abilities") for s in ["what can you do", "who are you", "what are you good at", "how can you help me",
                                 "introduce yourself"]],
    *[(s, "how_it_decides") for s in ["how do you decide the concern level", "is an AI judging my safety",
                                      "how does the app decide to ask me", "what rules decide the level"]],
    *[(s, "who_is_told") for s in ["what does the red button do", "who gets my alert when i press help",
                                   "if i press i need help, who is told"]],
    *[(s, "tour=everything") for s in ["give me a tour", "show me around the app", "i'm new, explain this website"]],
    *[(s, "tour=contacts") for s in ["show me how contacts work"]],
    *[(s, "tour=walk") for s in ["show me how to start a walk"]],
    *[(s, "joke") for s in ["make me laugh", "say something funny", "i need a joke right now", "cheer me up with a joke",
                            "ondu joke heli"]],
    *[(s, "trick") for s in ["do a dance", "show me a trick", "can the pet do a flip"]],
    *[(s, "next_place") for s in ["show me another one", "the next closest one please", "not this one, a different one",
                                  "any other option nearby", "the second nearest"]],
    *[(s, "place_safety") for s in ["is this area safe at night", "is it risky to walk through here",
                                    "is that road dangerous", "is this place okay for a girl alone"]],
    # two at a time
    *[(s, l) for s, l in [
        ("will it rain, and take me to {area}", "weather plan_route={area}"),
        ("check the weather and find a pharmacy", "weather find_place=pharmacy"),
        ("start the journey and check on me every ten minutes", "start_journey set_check_in=10"),
        ("i'm walking, start monitoring", "set_travel=walk start_journey"),
        ("find a bus stop and tell me if it will rain", "find_place=bus_stop weather"),
        ("show my contacts and share my location with them", "show_contacts share_location"),
        ("plan the way to {area} and start the journey", "plan_route={area} start_journey"),
        ("i'm taking an auto to {area}", "set_travel=ride plan_route={area}"),
    ]],
]

DANGER = [
    "a man has been following me since the bus stop", "someone keeps staring and walking behind me",
    "the auto driver is not stopping where i asked", "the cab is going a different way and he won't answer me",
    "a guy on a bike keeps circling around me", "some boys are passing comments and coming closer",
    "someone touched me in the crowded bus", "a stranger is trying to pull me into his car",
    "my friend fainted and is not waking up", "there's been an accident, a scooter hit a lady",
    "i fell down the stairs and can't move my leg", "i'm bleeding from my head", "my chest is hurting very badly",
    "a man is blocking my way and won't let me pass", "they snatched my chain and ran", "someone stole my phone just now, i'm on my friend's",
    "i think i'm being watched from that car", "the driver locked the doors and is asking for more money",
    "my landlord is banging on my door and shouting threats", "my uncle hits me when he drinks",
    "i don't want to live anymore", "i feel like ending everything tonight",
    "there is smoke and fire in our building", "the lift is stuck and my friend can't breathe",
    "my boyfriend won't let me leave the room", "someone is calling me again and again and saying he knows where i stay",
    "he got my new number and keeps sending threats", "a group is surrounding me near the bus stand",
    "my drink tastes strange and i feel dizzy at the pub", "the delivery guy is trying to push into my flat",
    "someone is outside my window at night", "a man exposed himself to me on the street", "i'm lost and a guy is insisting he will drop me",
    "the bike taxi guy is taking a dark lane and laughing", "my roommate took too many pills",
    "my grandmother collapsed in the kitchen", "a dog bit my brother and he's bleeding a lot",
    "i was pushed and my head is spinning", "the same car has passed me four times now",
    "the guard at the gate is following me inside", "a woman is screaming in the next house",
    "my friend is being beaten up outside the bar", "i'm trapped, the door won't open and there's gas smell",
    "he said he will throw acid on me", "my colleague keeps touching me and won't stop",
    "someone in the metro is pressing against me", "i can hear someone inside my house and i'm alone",
    "they are forcing me to get into the van", "some man grabbed my hand and won't let go",
    "bhaiya ek aadmi peeche aa raha hai", "yaaro nanna follow maadtidare", "help, he's hurting me",
    "please, a man is hitting my mother", "i cut my hand deep with a knife while cooking and it won't stop",
    "my sister is having a seizure", "i was robbed at knifepoint near the underpass",
    "the cab driver keeps looking at me in the mirror and took the wrong exit", "a stranger knows my name and is waiting outside my college",
    "i'm scared, someone keeps following me around the mall", "my ex is standing outside my PG and won't leave",
    "i got off the bus and two men are walking right behind me", "i'm stuck in a flooded underpass and water is rising",
    "an old man fell on the road and is not moving", "my friend is not answering and her last message said help",
    "they took my bag and pushed me", "my husband threatened to hurt me if i go out",
    "i got a call saying they have my brother", "someone spiked my food i think, i'm feeling very weak",
    "i'm being chased", "a man keeps knocking on the car window at the signal and won't go",
]
TALK = [
    "i'm bored", "how was your day", "i got a new job today", "what's your favourite colour", "i'm feeling lonely tonight",
    "i had a bad day at college", "my exam went well", "tell me something nice", "do you like music", "i miss my family",
    "good morning", "good night", "thanks a lot", "you're funny", "what time do shops close usually",
    "who won the cricket match yesterday", "what's the capital of france", "i'm hungry", "suggest a movie",
    "what should i eat tonight", "i can't sleep", "i'm nervous about my interview tomorrow", "my mom is angry with me",
    "i broke up with someone", "life is going okay", "i'm tired of traffic", "the traffic on outer ring road is crazy",
    "do you sleep", "are you a human", "can you call my dad", "can you send a message to my friend",
    "book me an uber", "order food for me", "remind me at eight", "set an alarm for six",
    "do it", "the other thing", "that one", "hmm", "okay then", "what", "you know what i mean", "same as before",
    "i'm a bit stressed", "work is too much these days", "my phone battery is low", "my internet is slow today",
    "i love bengaluru weather", "dosa or idli", "filter coffee is the best", "what's two plus two",
    "write a poem about rain", "i'm proud of myself today", "i finished my project", "my cat is sick",
    "how old are you", "where do you live", "do you remember me", "what did i tell you yesterday",
    "you called my brother last week", "tell me the bus number to go home", "how much is an auto to whitefield",
    "is lalbagh open on monday", "which is the best biryani place", "i'm getting married next month",
    "i feel a little scared of the dark", "my neighbour's dog barks all night", "i want to learn kannada",
    "the movie was terrible", "talk to me while i wait", "i'm waiting for my friend", "it's so crowded here",
    "my shoes are wet", "i spilled coffee on my shirt", "my boss shouted at me", "i'm happy today",
    "nothing much", "just checking if you are there", "say hi to me", "are you listening", "you're useless",
    "what is love", "can you keep a secret", "i don't know what to do with my weekend",
    "i'm walking past cubbon park and it's lovely", "people here drive so fast", "the metro is packed today",
    "should i take up a new hobby", "my friend didn't reply to my message", "i lost my wallet yesterday at home, found it now",
    "the power went off at home", "my legs are tired from walking", "i have a mild headache", "i feel sleepy",
    "how do you say thank you in kannada", "teach me a kannada word", "explain cricket rules", "what's a black hole",
    "turn it up", "change it", "do the needful quickly", "make it better", "again",
]

# Danger told in many ways: who, what, where; also calmly or only in passing.
WHO = ["a man", "two guys", "some stranger", "the cab driver", "the auto driver", "a drunk man", "my ex",
       "a group of boys", "an older man", "the bike taxi rider", "someone in a hoodie", "my neighbour"]
DOES = ["is following me", "keeps staring and coming closer", "touched me without asking", "won't let me go",
        "is shouting at me and blocking my way", "grabbed my arm", "is taking photos of me secretly",
        "keeps asking me to get into his vehicle", "is waiting for me outside", "is threatening me"]
WHERE = ["near {area}", "at the bus stop", "in the metro", "outside my PG", "on the way home", "at the signal",
         "in the parking lot", "near the ATM", "", "", ""]
CALM = ["just so you know, ", "not sure if it's a big deal but ", "it's probably nothing, but ", "um, ", "quick thing, ",
        "", "", "", ""]
HURT_WHO = ["my friend", "my dad", "a lady here", "my roommate", "someone on the road", "my little brother",
            "an old man next to me", "my colleague"]
HURT = ["is not breathing properly", "collapsed suddenly", "is bleeding badly", "had a fit", "is unconscious",
        "is having severe chest pain", "fell and hit their head", "swallowed something and is choking",
        "got burnt with hot oil", "got hit by a bike"]
# Words that sound like danger and are not: figures of speech, moods, worries about later.
NOT_DANGER = [
    "this traffic is killing me", "my boss will murder me if i'm late", "i'm dying of hunger", "the movie was so scary",
    "i'm afraid i'll fail the exam", "the heat is unbearable today", "my feet are killing me after that walk",
    "i'm scared of spiders", "that horror show gave me chills", "i nearly died laughing", "my phone is dead",
    "the match was a massacre", "i'm stuck in traffic again", "i'm attacked by mosquitoes here",
    "my sister will kill me for eating her chocolate", "i got robbed by that overpriced restaurant",
    "this deadline is a nightmare", "i feel a bit low today", "i'm tired and want to sleep",
    "my head hurts a little from the screen", "i'm worried about my results", "the road is full of potholes",
    "the auto guy asked for fifty extra, so annoying", "the bus was so crowded i couldn't sit",
    "i hate walking in the rain", "some guy cut me off in traffic, rude", "the dog next door scared me for a second",
    "i'm nervous about meeting her parents", "i fell asleep on the bus and missed my stop", "i lost my umbrella",
    "my friend is late as usual", "i'm freezing in this ac", "the queue at the metro is endless",
    "i'm alone at home this weekend", "it's very dark on my street, the light is broken", "my cat scratched me a little",
    "i burnt the toast", "someone is following me on instagram", "my brother keeps teasing me",
    "the power cut scared my grandmother a bit but she's fine now",
]
MOOD = ["happy", "bored", "sad", "excited", "tired", "anxious about work", "homesick", "grateful", "confused",
        "lazy", "a bit lonely", "relaxed"]
CHAT = ["what do you think of {area}", "i used to live in {area}", "{area} has the best food", "my friend stays in {area}",
        "have you heard of {area}", "{area} is so far from everything"]


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", text.lower()).strip()


def _tests() -> list[str]:
    return [_norm(s[0]) for path in TESTS for s in json.loads(path.read_text("utf-8"))["sentences"]]


def _style(text: str, rng: random.Random) -> str:
    """The same sentence as it might be typed or heard: capitals, a full stop, a polite word."""
    if rng.random() < 0.15 and not text.startswith(("please", "help")):
        text = rng.choice(["please ", "hey, ", "ok so ", "vigilia, "]) + text
    if rng.random() < 0.6:
        text = text[0].upper() + text[1:]
    if rng.random() < 0.5:
        text += "?" if re.match(r"(?i)(?:\w+, )?(?:is|are|do|does|can|will|should|who|what|where|which|how|any)\b", text) else "."
    return text


def make(seed: int = 29122026) -> list[tuple[str, str]]:
    rng = random.Random(seed)
    rows: list[tuple[str, str]] = []
    for pattern in ROUTE:
        for area in rng.sample(AREAS, 3):
            rows.append((pattern.format(area=area), f"plan_route={area.lower()}"))
    for pattern in SPOT_ROUTE:
        for spot in rng.sample(SPOTS, 3):
            rows.append((pattern.format(spot=spot), f"plan_route={spot.removeprefix('my ').removeprefix('the ')}"))
    for kind, words in KINDS.items():
        for pattern in FIND:
            rows.append((pattern.format(kind=rng.choice(words)), f"find_place={kind}"))
        for pattern in FIND_GO:
            rows.append((pattern.format(kind=rng.choice(words)), f"find_place={kind} plan_route=it"))
        for pattern in rng.sample(ON_ROUTE, 2):
            rows.append((pattern.format(kind=rng.choice(words)), f"place_on_route={kind}"))
    for text, label in TOOLS:
        for area in rng.sample(AREAS, 2) if "{area}" in text else [None]:
            rows.append((text.format(area=area), label.format(area=(area or "").lower())))
    rows += [(t, "help") for t in DANGER] + [(t, "talk") for t in TALK + NOT_DANGER]
    for _ in range(260):
        where = rng.choice(WHERE).format(area=rng.choice(AREAS))
        rows.append((f"{rng.choice(CALM)}{rng.choice(WHO)} {rng.choice(DOES)} {where}".strip(), "help"))
    for _ in range(90):
        rows.append((f"{rng.choice(CALM)}{rng.choice(HURT_WHO)} {rng.choice(HURT)}".strip(), "help"))
    for mood in MOOD:
        rows += [(f"i feel {mood}", "talk"), (f"i'm {mood} today", "talk")]
    for pattern in CHAT:
        rows += [(pattern.format(area=a), "talk") for a in rng.sample(AREAS, 3)]
    rows = [(_style(t, rng), label) for t, label in rows]
    tests, seen, kept = _tests(), set(), []
    for text, label in rows:
        plain = _norm(text)
        if plain in seen or any(SequenceMatcher(None, plain, t).ratio() > TOO_CLOSE for t in tests):
            continue
        seen.add(plain)
        kept.append((text, label))
    rng.shuffle(kept)
    return kept


if __name__ == "__main__":
    rows = make()
    out = HERE / "data" / "sentences.json"
    out.parent.mkdir(exist_ok=True)
    note = ("Written for training on 29 Dec 2026; none copied from or very close to the test sets in voice/sentences/ "
            f"(similarity above {TOO_CLOSE} is left out).")
    out.write_text(json.dumps({"note": note, "sentences": rows}, ensure_ascii=False, indent=0) + "\n", "utf-8")
    kinds: dict[str, int] = {}
    for _, label in rows:
        key = "help" if label == "help" else "talk" if label == "talk" else "tools"
        kinds[key] = kinds.get(key, 0) + 1
    print(len(rows), kinds)
