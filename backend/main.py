
from pathlib import Path
import joblib
import numpy as np
import pandas as pd

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ==========================================
# PATHS
# ==========================================

BASE_DIR = Path(__file__).resolve().parent.parent
MODEL_DIR = BASE_DIR / "notebooks" / "saved_models"

MODEL_PATH = MODEL_DIR / "land_acquisition_xgboost.pkl"
PREPROCESSOR_PATH = MODEL_DIR / "land_acquisition_preprocessor.pkl"
ENCODER_PATH = MODEL_DIR / "risk_label_encoder.pkl"

# ==========================================
# LOAD UPDATED MODEL ARTIFACTS
# ==========================================

def load_artifact(path):
    if not path.exists():
        raise FileNotFoundError(f"Missing artifact: {path}")

    print(f"Loading: {path}")
    artifact = joblib.load(path)
    print(f"Successfully loaded: {path.name}")

    return artifact


model = load_artifact(MODEL_PATH)
preprocessor = load_artifact(PREPROCESSOR_PATH)
label_encoder = load_artifact(ENCODER_PATH)

FEATURE_NAMES = list(preprocessor.feature_names_in_)

EXPECTED_CLASSES = {"High", "Medium", "Low"}

if set(map(str, label_encoder.classes_)) != EXPECTED_CLASSES:
    raise ValueError(
        f"Expected classes {EXPECTED_CLASSES}, "
        f"but loaded {label_encoder.classes_}"
    )

print("Model features:", FEATURE_NAMES)
print("Risk classes:", label_encoder.classes_)

# ==========================================
# FASTAPI
# ==========================================

app = FastAPI(
    title="LandRisk AI",
    description="India Land Acquisition Risk Intelligence API",
    version="2.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)

# ==========================================
# REQUEST MODEL
# ==========================================

class PredictionRequest(BaseModel):
    features: dict


# ==========================================
# INPUT PREPARATION
# ==========================================

def prepare_input(features):

    missing = [
        feature for feature in FEATURE_NAMES
        if feature not in features
    ]

    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Missing features: {missing}"
        )

    input_df = pd.DataFrame(
        [{
            feature: features[feature]
            for feature in FEATURE_NAMES
        }],
        columns=FEATURE_NAMES
    )

    return input_df


# ==========================================
# RISK PREDICTION
# ==========================================

def predict_risk(features):

    input_df = prepare_input(features)

    try:
        transformed = preprocessor.transform(input_df)

        prediction = model.predict(transformed)[0]
        probabilities = model.predict_proba(transformed)[0]

        predicted_label = label_encoder.inverse_transform(
            np.array([int(prediction)])
        )[0]

        probability_map = {
            str(label): round(float(probability), 4)
            for label, probability in zip(
                label_encoder.classes_,
                probabilities
            )
        }

        return {
            "prediction": str(predicted_label),
            "probabilities": probability_map
        }

    except HTTPException:
        raise

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=str(error)
        )


# ==========================================
# API ROUTES
# ==========================================

@app.get("/")
def home():
    return {
        "message": "LandRisk AI API is running",
        "status": "online"
    }


@app.get("/api/health")
def health():
    return {
        "status": "healthy",
        "model_loaded": model is not None,
        "preprocessor_loaded": preprocessor is not None,
        "encoder_loaded": label_encoder is not None,
        "risk_classes": label_encoder.classes_.tolist()
    }


# ==========================================
# DYNAMIC FEATURE SCHEMA
# ==========================================

@app.get("/api/schema")
def schema():

    categorical_options = {}

    for name, transformer, columns in preprocessor.transformers_:

        if isinstance(columns, str):
            columns = [columns]

        if transformer in ("drop", "passthrough"):
            continue

        if hasattr(transformer, "named_steps"):

            for step in transformer.named_steps.values():

                if hasattr(step, "categories_"):

                    for column, categories in zip(
                        columns,
                        step.categories_
                    ):

                        categorical_options[column] = [
                            str(value) for value in categories
                        ]

    return {
        "features": FEATURE_NAMES,
        "categorical_options": categorical_options
    }


# ==========================================
# PREDICTION ENDPOINT
# ==========================================

@app.post("/api/predict")
def predict(request: PredictionRequest):
    return predict_risk(request.features)


# ==========================================
# WHAT-IF ENDPOINT
# ==========================================

@app.post("/api/what-if")
def what_if(request: PredictionRequest):

    original = predict_risk(request.features)
    scenarios = []

    for feature in FEATURE_NAMES:

        modified = request.features.copy()
        value = modified[feature]

        if isinstance(value, (int, float)) and not isinstance(value, bool):

            modified[feature] = value * 1.2

            try:
                result = predict_risk(modified)

                scenarios.append({
                    "changed_feature": feature,
                    "original_value": value,
                    "modified_value": modified[feature],
                    "prediction": result["prediction"],
                    "probabilities": result["probabilities"]
                })

            except HTTPException:
                continue

    return {
        "original_prediction": original,
        "scenarios": scenarios
    }


# ==========================================
# FEATURE IMPORTANCE
# ==========================================

@app.get("/api/insights")
def insights():

    if not hasattr(model, "feature_importances_"):
        return {
            "feature_importance": {},
            "message": "Feature importance unavailable"
        }

    try:
        transformed_names = preprocessor.get_feature_names_out()
        importances = model.feature_importances_

        raw_importance = {
            feature: 0.0 for feature in FEATURE_NAMES
        }

        for transformed_name, importance in zip(
            transformed_names, importances
        ):

            name = str(transformed_name)

            for feature in FEATURE_NAMES:

                if (
                    name == f"numerical__{feature}"
                    or name.startswith(f"categorical__{feature}_")
                ):
                    raw_importance[feature] += float(importance)
                    break

        sorted_importance = dict(
            sorted(
                {
                    name: round(value, 5)
                    for name, value in raw_importance.items()
                }.items(),
                key=lambda item: item[1],
                reverse=True
            )
        )

        return {
            "feature_importance": sorted_importance
        }

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"Feature importance error: {str(error)}"
        )
