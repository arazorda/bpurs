module Main where

import Prelude

import BenchTarget (computeChecksum, formatSummary)
import Data.Argonaut.Core (stringify)
import Data.Argonaut.Encode (encodeJson)
import Data.Array as Array
import Data.Either (Either(..))
import Data.Map as Map
import Data.Maybe (Maybe(..))
import Data.Tuple (Tuple(..))
import Effect (Effect)
import Effect.Console (log)
import Parsing (runParser)
import Parsing.String (string)

main :: Effect Unit
main = do
  let
    xs = Array.range 1 20
    summary = formatSummary "bpurs-corpus" xs
    checksum = computeChecksum xs
    m = Map.fromFoldable [ Tuple "checksum" checksum, Tuple "len" (Array.length xs) ]
    jsonText = stringify (encodeJson { summary, checksum, size: Map.size m })
    parsed = case runParser "bpurs" (string "bpurs") of
      Right s -> s
      Left _ -> "err"
  log (parsed <> ":" <> show (Map.lookup "checksum" m == Just checksum) <> ":" <> jsonText)
