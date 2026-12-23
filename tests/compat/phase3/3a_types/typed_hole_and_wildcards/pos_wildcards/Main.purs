module Main where

idVis :: forall @a. a -> a
idVis x = x

-- VTA wildcard @_ MUST NOT emit WildcardInferredType
noWarnVta :: Int
noWarnVta = idVis @_ 42

-- Ordinary type wildcard `_` MUST emit WildcardInferredType
warnWildcard :: _
warnWildcard = 99
