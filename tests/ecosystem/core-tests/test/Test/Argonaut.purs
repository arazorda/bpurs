module Test.Argonaut (runTests) where

import Prelude

import Data.Argonaut as A
import Data.Argonaut.Core as J
import Data.Argonaut.Decode (class DecodeJson, decodeJson, (.:), (.:?))
import Data.Argonaut.Encode (class EncodeJson, encodeJson, (:=), (~>))
import Data.Argonaut.Parser (jsonParser)
import Data.Either (Either(..))
import Data.Maybe (Maybe(..))
import Effect (Effect)
import Test.Assert (assertEqual)

newtype Item = Item
  { name :: String
  , qty :: Int
  , note :: Maybe String
  }

derive instance eqItem :: Eq Item

instance showItem :: Show Item where
  show (Item r) = "Item(" <> r.name <> "," <> show r.qty <> "," <> show r.note <> ")"

instance encodeItem :: EncodeJson Item where
  encodeJson (Item r) =
    "name" := r.name
      ~> "qty" := r.qty
      ~> "note" := r.note
      ~> J.jsonEmptyObject

instance decodeItem :: DecodeJson Item where
  decodeJson json = do
    obj <- decodeJson json
    name <- obj .: "name"
    qty <- obj .: "qty"
    note <- obj .:? "note"
    pure $ Item { name, qty, note }

runTests :: Effect Int
runTests = do
  let
    item1 = Item { name: "widget", qty: 5, note: Just "fragile" }
    item2 = Item { name: "bolt", qty: 100, note: Nothing }
    s1 = J.stringify (encodeJson item1)
    s2 = J.stringify (encodeJson item2)
  let
    parseAndDecode :: forall a. DecodeJson a => String -> Either String a
    parseAndDecode s = case jsonParser s of
      Left e -> Left e
      Right j -> case decodeJson j of
        Left e -> Left (A.printJsonDecodeError e)
        Right v -> Right v
  assertEqual { expected: Right item1, actual: parseAndDecode s1 }
  assertEqual { expected: Right item2, actual: parseAndDecode s2 }
  -- Generic record EncodeJson / DecodeJson via RowToList
  let rec = { x: 42, y: "hello", z: [ true, false ], nested: { a: 1, b: Just "ok" } }
  assertEqual { expected: Right rec, actual: decodeJson (encodeJson rec) }
  -- Array & Either & Maybe round-trips
  assertEqual { expected: Right [ 1, 2, 3, 4 ], actual: decodeJson (encodeJson [ 1, 2, 3, 4 ]) }
  assertEqual { expected: Right (Left "oops" :: Either String Int), actual: decodeJson (encodeJson (Left "oops" :: Either String Int)) }
  assertEqual { expected: Right (Right 99 :: Either String Int), actual: decodeJson (encodeJson (Right 99 :: Either String Int)) }
  -- Invalid JSON parse & decode error
  assertEqual
    { expected: true
    , actual: case jsonParser "{invalid" of
        Left _ -> true
        Right _ -> false
    }
  assertEqual
    { expected: true
    , actual: case (decodeJson (J.fromString "not-an-int") :: Either _ Int) of
        Left _ -> true
        Right _ -> false
    }
  -- Escaped unicode strings round-trip
  let special = "line1\n\"quoted\"\\backslash\t🚀"
  assertEqual
    { expected: Right special :: Either String String
    , actual: parseAndDecode (J.stringify (encodeJson special))
    }
  pure 9
