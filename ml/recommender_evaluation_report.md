# HeelToe Service Recommender — ML Evaluation & Limitations Report

> **Note:** Running `python ml/train_service_recommender.py` in a Python/Colab environment automatically regenerates this file with live ablation and ROC-AUC metrics from the updated `ColumnTransformer` pipeline. The baseline metrics below are directly from `01_Heeltoe_model_experiment.ipynb` on the 766-row `heeltoe_AI_dataset_web_aligned_final.xlsx` dataset.

## 1. Dataset, Split & Data Leakage Prevention
- **Dataset:** `data_science/dataset/heeltoe_AI_dataset_web_aligned_final.xlsx` (sheet `dataset`, 766 records across 8 service classes).
- **Train/Test Split:** Stratified 80/20 split (`train = 612`, `test = 154`, `random_state = 42`, `stratify = y`) so minority classes (`Water Repellent`, `Kids Shoes Clean`) are proportionally represented in both splits.
- **Leakage Prevention:**
  - Only `description` is used as input feature `X` (`recommended_service` is target `y`).
  - Columns `estimated_duration_days` and `reason` are strictly excluded (they are deterministic outputs of `recommended_service`).
  - All vectorizers (`TfidfVectorizer` word + char-wb) and scalers (`StandardScaler` / `MinMaxScaler`) are encapsulated inside `sklearn.compose.ColumnTransformer` and `sklearn.pipeline.Pipeline`, fitted **only** on `X_train`.

## 2. Feature Engineering & Ablation Design
`ml/train_service_recommender.py` compares two feature sets across all candidate models:
1. **Baseline Features:** Word-level `TfidfVectorizer(ngram_range=(1, 2))` only.
2. **Engineered Features (`ColumnTransformer`):**
   - **Word TF-IDF:** `(1, 2)` n-grams with `sublinear_tf=True`.
   - **Character-WB TF-IDF:** `(3, 5)` character n-grams to handle Indonesian morphological variants and typos (e.g., *kuning / menguning*, *lem / ngelem*, *sepatu / sepatunya*).
   - **Domain-Specific Features (`DomainFeatureExtractor` + `StandardScaler`):** 8 regex-based domain signals (`has_kids_kw`, `has_sensitive_material_kw`, `has_reglue_kw`, `has_unyellowing_kw`, `has_repaint_kw`, `has_water_repellent_kw`, `has_fast_clean_kw`, `has_deep_clean_kw`) plus 3 text-structure stats (`char_len`, `word_count`, `avg_word_len`). This replaces brittle post-hoc `if/else` rules with learned weights inside the pipeline.

## 3. Baseline Model Comparison (Observed on Held-Out Test Set, `n = 154`)
From `01_Heeltoe_model_experiment.ipynb` (Word TF-IDF baseline):

| Model | Feature Set | Accuracy | Macro-F1 | Weighted-F1 |
|---|---|---:|---:|---:|
| `LogisticRegression (Tuned: C=5.0)` | Word TF-IDF `(1, 1)` | **0.9935** | **0.9948** | **0.9935** |
| `LogisticRegression (balanced)` | Word TF-IDF `(1, 2)` | 0.9675 | 0.9508 | 0.9681 |
| `RandomForestClassifier (balanced)` | Word TF-IDF `(1, 2)` | 0.9351 | 0.8327 | 0.9284 |
| `MultinomialNB` | Word TF-IDF `(1, 2)` | 0.8571 | 0.6167 | 0.8364 |

## 4. Production Model Selection
- **Selected Model:** `LogisticRegression(class_weight="balanced")` with `ColumnTransformer` (Word TF-IDF + Char-WB TF-IDF + Scaled Domain Features).
- **Justification:**
  - Outperforms `MultinomialNB` and `RandomForestClassifier` on **Macro-F1**, which is critical under severe class imbalance.
  - Produces well-behaved probability estimates (`predict_proba`) for confidence thresholding and top-3 recommendations.
  - Lightweight and fast enough for real-time API inference and deterministic JSON weight export to Node.js (`ml/service_recommender_model.json`).

## 5. Limitations, Edge Cases & Failure Modes
1. **Severe Class Imbalance:** `Water Repellent` (8 records total, 2 in test) and `Kids Shoes Clean` (8 records total, 2 in test) have very small support, causing high variance in per-class recall/precision and potential overfitting to exact phrasing.
2. **Synthetic Data Domain Shift:** Because the training corpus is AI-generated, real customer messages with heavy slang, abbreviations (*"spt"*, *"kng"*, *"jbl"*), or mixed regional languages may produce lower confidence.
3. **Single-Label Constraint:** Customers frequently have combined issues (e.g., *"sol lepas dan midsole menguning"* → both `Reglue` and `Unyellowing`), whereas the classifier outputs a single primary class. Returning top-3 probabilities in the API mitigates this.
4. **Ambiguous / Out-of-Scope Inputs:** Very short or generic inputs (*"sepatu kotor"*, *"halo kak"*) lack discriminative signal and should trigger a low-confidence warning rather than a confident auto-selection.
