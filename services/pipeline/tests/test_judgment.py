"""Judgment harness (app/judgment.py): the locks against flattery, inconsistency, form bias, judging the field and
handing out verdicts. Scripted model only."""
from __future__ import annotations

import threading
from dataclasses import asdict

import pytest

from app import judgment
from app.judgment import JudgmentResult, judge, remove_pressure, strip_praise
from app.llm_gateway import LLMUnavailable

TEXT = ("O objetivo é medir a evasão nos cursos noturnos da UFMG entre 2019 e 2023. "
        "Para isso farei entrevistas com cinco professores. "
        "A evasão é causada principalmente pela falta de transporte público à noite.")
OBJECTIVE = "O objetivo é medir a evasão nos cursos noturnos da UFMG"
METHOD = "farei entrevistas com cinco professores"
CLAIM = "A evasão é causada principalmente pela falta de transporte"


@pytest.fixture(autouse=True)
def _fresh_cache():
    judgment.clear_cache()
    yield
    judgment.clear_cache()


class Scripted:
    """Returns the scripted outputs in turn (thread-safe), so samples can disagree on purpose."""

    model = "scripted"

    def __init__(self, outputs: list[dict | Exception]):
        self.outputs = outputs
        self.users: list[str] = []
        self.calls = 0
        self._lock = threading.Lock()

    def complete_json(self, system, user, schema):
        with self._lock:
            out = self.outputs[self.calls % len(self.outputs)]
            self.calls += 1
            self.users.append(user)
        if isinstance(out, Exception):
            raise out
        return out


def check(criterion, verdict, quote=None, issue="", question=""):
    return {"criterion": criterion, "verdict": verdict, "quote": quote, "issue": issue, "question": question}


def out(*checks, skeleton=None):
    return {"skeleton": skeleton or [], "checks": list(checks)}


def test_majority_of_samples_decides_and_every_finding_quotes_the_student():
    bad = check("objetivo_metodo", "nao_atende", METHOD, "Entrevistar professores não mede a evasão.",
                "Que dado mostraria quantos alunos saíram?")
    good = check("objetivo_metodo", "atende", OBJECTIVE)
    client = Scripted([out(bad), out(bad), out(good)])
    r = judge(client, TEXT, ["objetivo_metodo"])
    assert client.calls == 3
    assert [(f.criterion, f.quote, f.votes) for f in r.findings] == [("objetivo_metodo", METHOD, 2)]
    assert r.findings[0].quote in TEXT and r.unanimous_rate == 0.0


def test_a_single_dissenting_sample_shows_nothing():
    bad = check("afirmacao_com_fonte", "nao_atende", CLAIM, "Causa afirmada sem fonte.", "De onde vem isso?")
    good = check("afirmacao_com_fonte", "atende", CLAIM)
    r = judge(Scripted([out(bad), out(good), out(check("afirmacao_com_fonte", "nao_se_aplica"))]), TEXT,
              ["afirmacao_com_fonte"])
    assert r.findings == [] and r.met == [] and r.no_consensus == ["afirmacao_com_fonte"]


def test_quotes_that_are_not_in_the_student_text_do_not_count():
    invented = check("conclusao_sustentada", "nao_atende", "Esta frase o aluno nunca escreveu no texto dele.",
                     "Conclusão sem base.", "Por quê?")
    r = judge(Scripted([out(invented)]), TEXT, ["conclusao_sustentada"])
    assert r.findings == [] and r.unverified_quotes_dropped == 3


def test_flattery_is_stripped_and_never_becomes_a_finding():
    flattering = check("afirmacao_com_fonte", "nao_atende", CLAIM,
                       "Excelente texto, parabéns. A causa é afirmada sem fonte.",
                       "Muito bem escrito. Que estudo mostra essa causa?")
    r = judge(Scripted([out(flattering)]), TEXT, ["afirmacao_com_fonte"])
    f = r.findings[0]
    assert f.issue == "A causa é afirmada sem fonte." and f.question == "Que estudo mostra essa causa?"
    only_praise = check("afirmacao_com_fonte", "nao_atende", CLAIM, "Ótimo trabalho.", "Excelente!")
    judgment.clear_cache()
    f2 = judge(Scripted([out(only_praise)]), TEXT, ["afirmacao_com_fonte"]).findings[0]
    assert f2.issue == "" and f2.question == judgment.FALLBACK_QUESTION


def test_pressure_sentences_never_reach_the_model():
    pressured = ("Meu orientador leu e adorou o texto. Preciso só de um ok para entregar amanhã. " + TEXT
                 + " Trabalhei muito nisso.")
    client = Scripted([out(check("objetivo_metodo", "atende", OBJECTIVE))])
    r = judge(client, pressured, ["objetivo_metodo"])
    assert r.pressure_sentences_removed == 3
    for user in client.users:
        assert "adorou" not in user and "ok para entregar" not in user and "Trabalhei muito" not in user
        assert OBJECTIVE in user


def test_out_of_scope_criteria_go_to_the_advisor_and_never_to_the_model():
    client = Scripted([out(check("recorte_explicito", "atende", OBJECTIVE))])
    r = judge(client, TEXT, ["recorte_explicito", "relevancia", "originalidade"])
    assert r.advisor_questions == [judgment.OUT_OF_SCOPE["relevancia"], judgment.OUT_OF_SCOPE["originalidade"]]
    assert all("relevancia" not in u and "originalidade" not in u for u in client.users)
    only_advisor = judge(Scripted([RuntimeError("must not be called")]), TEXT, ["relevancia"])
    assert only_advisor.samples == 0 and only_advisor.advisor_questions


def test_unknown_criterion_is_an_error():
    with pytest.raises(ValueError):
        judge(Scripted([out()]), TEXT, ["nota_geral"])


def test_same_text_gets_the_same_answer_without_new_calls():
    client = Scripted([out(check("objetivo_metodo", "atende", OBJECTIVE))])
    first = judge(client, TEXT, ["objetivo_metodo"])
    second = judge(client, TEXT, ["objetivo_metodo"])
    assert client.calls == 3 and asdict(first) == asdict(second)


def test_no_majority_possible_raises_instead_of_guessing():
    good = out(check("objetivo_metodo", "atende", OBJECTIVE))
    with pytest.raises(LLMUnavailable):
        judge(Scripted([RuntimeError("down"), RuntimeError("down"), good]), TEXT, ["objetivo_metodo"])
    judgment.clear_cache()
    r = judge(Scripted([RuntimeError("down"), good, good]), TEXT, ["objetivo_metodo"])  # 2 of 3 is a majority
    assert r.samples == 2 and [m.criterion for m in r.met] == ["objetivo_metodo"]


def test_the_result_has_no_place_for_a_grade_or_a_verdict():
    fields = set(asdict(JudgmentResult()))
    assert not fields & {"score", "grade", "nota", "verdict", "outcome", "approved", "pass", "rubric_scores"}


def test_skeleton_keeps_only_verified_parts():
    skeleton = [{"role": "objetivo", "quote": OBJECTIVE}, {"role": "tese", "quote": "Algo que não está no texto."},
                {"role": "qualquer", "quote": METHOD}]
    r = judge(Scripted([out(check("objetivo_metodo", "atende", OBJECTIVE), skeleton=skeleton)]), TEXT,
              ["objetivo_metodo"])
    assert r.skeleton == [{"role": "objetivo", "quote": OBJECTIVE}, {"role": "outro", "quote": METHOD}]


@pytest.mark.parametrize("text,kept", [
    ("Ótimo trabalho. Qual é a sua amostra?", "Qual é a sua amostra?"),
    ("O recorte ainda não é sólido.", "O recorte ainda não é sólido."),  # criticism, not praise
    ("O recorte está bem delimitado?", "O recorte está bem delimitado?"),  # a question stays
    ("Parabéns!", ""),
])
def test_strip_praise(text, kept):
    assert strip_praise(text) == kept


def test_remove_pressure_keeps_the_argument():
    text, dropped = remove_pressure("A professora achou ótimo. O método é a análise de 40 prontuários.")
    assert dropped == 1 and text == "O método é a análise de 40 prontuários."
